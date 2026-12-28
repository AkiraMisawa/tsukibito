import { getDomain } from "tldts";
import { covers, type Offer } from "../shared/permissions.ts";
import { refusedSites } from "./chat.ts";
import { readIfExists, writeJson } from "./files.ts";
import type { JudgedSteps } from "./judgedSteps.ts";
import type { PermissionStore } from "./permissionStore.ts";

/** What makes it worth a question to the user: so many different sites, and so many pages in all */
const LEAST = { sites: 3, pages: 20 };

/** Services where each customer has a site. The public list of such places doesn't have these. */
const SHARED = new Set([
  "atlassian.net",
  "force.com",
  "notion.site",
  "salesforce.com",
  "service-now.com",
  "sharepoint.com",
  "slack.com",
  "zendesk.com",
]);

/**
 * How a site can be allowed together with others of the same owner, those with the fewest others
 * first: "*.b.example.com" and "*.example.com" for a.b.example.com, but not "*.co.jp" for example.co.jp.
 */
export function placesAbove(site: string): string[] {
  const owner = getDomain(site, { allowPrivateDomains: true });
  if (!owner || SHARED.has(owner)) return [];
  const names = site.split(".");
  const more = names.length - owner.split(".").length;
  return names.slice(0, more).map((_, index) => `*.${names.slice(index + 1).join(".")}`);
}

/** `over` means that the conversation went on, so that it doesn't show any more */
type Saved = Offer & { chatId: string; over?: boolean };

/**
 * Suggests to allow several sites together, so that the automatic mode checks less and the list of
 * what is allowed stays short. A conversation suggests each place only once.
 */
export class Offers {
  readonly #path: string;
  readonly #judged: JudgedSteps;
  readonly #permissions: PermissionStore;
  /** All that a conversation has suggested, oldest first */
  #made: Saved[];

  constructor(path: string, judged: JudgedSteps, permissions: PermissionStore) {
    this.#path = path;
    this.#judged = judged;
    this.#permissions = permissions;
    this.#made = JSON.parse(readIfExists(path) ?? "[]");
  }

  /** What the user could allow together, from the pages that were opened lately and the sites that they have allowed one by one */
  list(): Offer[] {
    const { always, scopes } = this.#permissions;
    const pages = this.#judged.list().flatMap(({ step, stopped }) =>
      step.kind === "page" ? { site: step.site, count: 1, stopped: !!stopped } : [],
    );
    const allowed = always.flatMap(({ kind, target, uses }) =>
      kind === "site" ? { site: target, count: uses, stopped: false } : [],
    );
    const opened = [...pages, ...allowed].filter(
      ({ site }) => !always.some((one) => one.target !== site && covers(one, { kind: "site", target: site })),
    );
    const refused = refusedSites(scopes);
    const byPlace = Map.groupBy(
      opened.flatMap((one) => placesAbove(one.site).map((target) => ({ ...one, target }))),
      ({ target }) => target,
    );
    const offers = [...byPlace].flatMap(([target, opened]) => {
      const sites = [...new Set(opened.map(({ site }) => site))].sort();
      const pages = opened.reduce((sum, { count }) => sum + count, 0);
      if (sites.length < LEAST.sites || pages < LEAST.pages) return [];
      if (opened.some(({ stopped }) => stopped) || refused.some((site) => isBelow(site, target))) return [];
      return { target, sites, pages };
    });
    // No more than what is needed for these sites.
    return offers.filter(({ target }) => !offers.some((other) => other.target !== target && isBelow(other.target, target)));
  }

  /** Called when a page of `site` was opened for a conversation. Returns whether that suggests something now. */
  look(chatId: string, site: string): boolean {
    if (this.of(chatId)) return false;
    const offer = this.list().find(
      ({ target }) =>
        isBelow(site, target) &&
        !this.#made.some((made) => made.target === target || (made.answer === "declined" && isBelow(made.target, target))),
    );
    if (offer) this.#save([...this.#made, { ...offer, chatId }]);
    return !!offer;
  }

  /** What a conversation suggests, or what the user has answered to that */
  of(chatId: string): Offer | undefined {
    const made = this.#made.find((one) => one.chatId === chatId && !one.over);
    if (!made) return undefined;
    const { target, sites, pages, answer } = made;
    return { target, sites, pages, answer };
  }

  /** Returns false if the conversation suggests nothing any more. */
  answer(chatId: string, answer: NonNullable<Offer["answer"]>): boolean {
    const offer = this.of(chatId);
    if (!offer || offer.answer) return false;
    if (answer === "allowed") this.#permissions.allow({ kind: "site", target: offer.target });
    this.#change(chatId, { answer });
    return true;
  }

  /** The user goes on with the conversation. Returns whether it had suggested something. */
  leave(chatId: string): boolean {
    const hasOne = !!this.of(chatId);
    if (hasOne) this.#change(chatId, { over: true });
    return hasOne;
  }

  #change(chatId: string, change: Partial<Saved>): void {
    this.#save(this.#made.map((one) => (one.chatId === chatId && !one.over ? { ...one, ...change } : one)));
  }

  #save(made: Saved[]): void {
    this.#made = made;
    writeJson(this.#path, made);
  }
}

const isBelow = (site: string, target: string) => site.endsWith(target.slice(1));
