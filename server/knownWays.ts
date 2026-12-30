import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { KnownWay } from "../shared/knownWays.ts";
import { readIfExists, writeJson } from "./files.ts";
import { findSecrets } from "./secretText.ts";

/** What nobody has used for so long goes away, unless the user has said it. */
const KEPT_MS = 90 * 24 * 60 * 60 * 1000;
/** So many for each repository. Experts get them with every copy. */
const MOST = 8;
/** Longer texts aren't worth telling everybody. */
const LONGEST = 300;

type Used = Pick<KnownWay, "what" | "how" | "commands" | "isUsersWay">;

/**
 * How conditions were verified, by repository. It is of this computer, like the commands. The app
 * keeps what has shown that a condition holds, for a change that the user has let through.
 */
export class KnownWays {
  readonly #path: string;
  #saved: KnownWay[];
  /** Which of them were used in a conversation, by the ids of both */
  readonly #counted = new Set<string>();

  constructor(path: string) {
    this.#path = path;
    this.#saved = JSON.parse(readIfExists(path) ?? "[]");
  }

  /** What still counts, in the order of its worth */
  get all(): KnownWay[] {
    const oldest = new Date(Date.now() - KEPT_MS).toISOString();
    return this.#saved
      .filter(({ isUsersWay, last }) => isUsersWay || last >= oldest)
      .sort(byWorth);
  }

  for(place: string): KnownWay[] {
    return this.all.filter(({ repository }) => repository === place);
  }

  /** Whether the user has said in an earlier request that they want something verified in this way */
  isUsersWay(places: string[], how: string): boolean {
    return this.all.some((one) => one.isUsersWay && places.includes(one.repository) && one.how === how);
  }

  /** Called when the user has let a change through, with how its conditions were verified. */
  used(chatId: string, place: string, ways: Used[]): void {
    for (const way of ways) {
      if (![way.what, way.how].every(isTellable)) continue;
      if (way.commands.every(isTellable)) this.#use(chatId, place, way);
      // The words of the user say enough, also without what ran. Those of an expert don't.
      else if (way.isUsersWay) this.#use(chatId, place, { ...way, commands: [] });
    }
  }

  /** The user wants it to be gone. It comes back if it is used again. */
  forget(id: string): void {
    this.#save(this.#saved.filter((one) => one.id !== id));
  }

  #use(chatId: string, place: string, used: Used): void {
    const known = this.for(place);
    const users = known.filter(({ isUsersWay }) => isUsersWay);
    // An expert can do what the user wants and say it in other words.
    const wanted = users.find((one) => one.how === used.how || hasSameCommands(one, used));
    // It can also have a reason for another way. That doesn't replace what the user wants.
    if (!used.isUsersWay && users.some((one) => one !== wanted && one.what === used.what)) return;
    const way = used.isUsersWay || !wanted ? used : { ...used, how: wanted.how, isUsersWay: true };

    const same = known.filter((one) => isSame(one, way));
    const { id, since, uses } = same[0] ?? { id: randomUUID(), since: new Date().toISOString(), uses: 0 };
    const key = `${chatId} ${id}`;
    const next = { ...way, id, repository: place, since, last: new Date().toISOString(), uses: this.#counted.has(key) ? uses : uses + 1 };
    this.#counted.add(key);
    const here = [next, ...known.filter((one) => !same.includes(one))].sort(byWorth);
    // What the user has said stays until they have it forgotten.
    const most = Math.max(MOST, here.filter(({ isUsersWay }) => isUsersWay).length);
    this.#save([...this.all.filter(({ repository }) => repository !== place), ...here.slice(0, most)]);
  }

  #save(ways: KnownWay[]): void {
    this.#saved = ways;
    writeJson(this.#path, ways);
  }
}

/** What the user has said comes first, then what has helped most often, then the latest. */
const byWorth = (one: KnownWay, other: KnownWay): number =>
  Number(other.isUsersWay ?? false) - Number(one.isUsersWay ?? false) || other.uses - one.uses || other.last.localeCompare(one.last);

const hasSameCommands = (one: Used, other: Used): boolean => one.commands.length > 0 && isDeepStrictEqual(one.commands, other.commands);

/** Whether only one of them is worth telling: both show the same thing, or show it in the same way */
function isSame(one: Used, other: Used): boolean {
  if (one.what === other.what) return true;
  // The same words of an expert, such as "a test", can stand for different commands.
  if (one.isUsersWay || one.commands.length === 0) return one.how === other.how;
  return hasSameCommands(one, other);
}

/** Whether others may see it: nothing secret, and nothing that takes many tokens */
const isTellable = (text: string): boolean => text.length <= LONGEST && !text.includes("\n") && findSecrets(text).length === 0;

/** What an expert learns with its copy */
export function describeKnownWays(ways: KnownWay[]): string[] {
  const [users, others] = [ways.filter(({ isUsersWay }) => isUsersWay), ways.filter(({ isUsersWay }) => !isUsersWay)].map((some) => some.map(describe));
  return [
    ...(users!.length > 0 ? [`The user wants conditions verified like this wherever it fits. Then give how in the same words:\n${users!.join("\n")}`] : []),
    ...(others!.length > 0 ? [`This has verified conditions here before. Use a better way if you find one:\n${others!.join("\n")}`] : []),
  ];
}

const describe = ({ what, how, commands }: KnownWay): string =>
  `- ${how}${commands.length > 0 ? `: ${commands.join(" && ")}` : ""} (for "${what}")`;
