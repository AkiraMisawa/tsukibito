import { covers, type Offer } from "../shared/permissions.ts";
import { refusedSites } from "./chat.ts";
import { readIfExists, writeJson } from "./files.ts";
import type { JudgedSteps } from "./judgedSteps.ts";
import type { PermissionStore } from "./permissionStore.ts";
import { placesAbove } from "./sites.ts";

/** What makes it worth a question to the user: so many different sites, and so many pages in all */
const LEAST = { sites: 3, pages: 20 };

/** `over` means that the conversation went on, so that it doesn't show any more */
type Saved = Pick<Offer, "target" | "answer"> & { chatId: string; over?: boolean };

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
    if (this.#open(chatId)) return false;
    const offer = this.list().find(
      ({ target }) =>
        isBelow(site, target) &&
        !this.#made.some((made) => made.target === target || (made.answer === "declined" && isBelow(made.target, target))),
    );
    if (offer) this.#save([...this.#made, { target: offer.target, chatId }]);
    return !!offer;
  }

  /**
   * What a conversation suggests, as long as there is still a reason for it, or what the user has
   * answered to that
   */
  of(chatId: string): Offer | undefined {
    const made = this.#open(chatId);
    if (made?.answer) return { target: made.target, sites: [], pages: 0, answer: made.answer };
    return made && this.list().find(({ target }) => target === made.target);
  }

  #open(chatId: string): Saved | undefined {
    return this.#made.find((one) => one.chatId === chatId && !one.over);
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
    const hasOne = !!this.#open(chatId);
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
