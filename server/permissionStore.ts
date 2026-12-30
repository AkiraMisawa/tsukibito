import type { Question } from "../shared/chat.ts";
import {
  covers,
  endOf,
  isSameTarget,
  mustAsk,
  toSite,
  type Allowed,
  type AlwaysAsked,
  type ShownAsked,
  type Target,
} from "../shared/permissions.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";
import { openedBy } from "./scopes.ts";

type Saved = {
  /** The scopes that the user has allowed for a whole conversation, by its id */
  conversations: Record<string, string[]>;
  always?: Allowed[];
  /** Counts more than what is allowed */
  asked?: ShownAsked[];
};

/**
 * What the user has allowed for longer than one call, and what they always want to be asked about. It is in words of the app, not of an SDK, so
 * that it means the same after every update.
 */
export class PermissionStore {
  readonly #path: string;
  readonly #saved: Saved;

  constructor(path: string) {
    this.#path = path;
    this.#saved = JSON.parse(readIfExists(path) ?? '{ "conversations": {} }');
  }

  has(chatId: string, scope: string): boolean {
    return this.#saved.conversations[chatId]?.includes(scope) ?? false;
  }

  add(chatId: string, scope: string): void {
    const { conversations } = this.#saved;
    conversations[chatId] = [...new Set([...(conversations[chatId] ?? []), scope])];
    this.#write();
  }

  /** Has what the user has decided for a conversation count for another one, too. */
  share(chatId: string, other: string): void {
    for (const scope of this.#saved.conversations[chatId] ?? []) this.add(other, scope);
  }

  /** Called when a conversation is deleted. */
  forget(chatId: string): void {
    if (!this.#saved.conversations[chatId]) return;
    delete this.#saved.conversations[chatId];
    this.#write();
  }

  /** The scopes that were allowed or refused in all conversations */
  get scopes(): string[] {
    return Object.values(this.#saved.conversations).flat();
  }

  /** What is allowed for good, in the order in which the user has allowed it */
  get always(): readonly Allowed[] {
    return this.#all.filter((one) => endOf(one).getTime() > Date.now());
  }

  /** What was allowed for good and has ended, because nobody has used it for long */
  get unused(): readonly Allowed[] {
    return this.#all.filter((one) => endOf(one).getTime() <= Date.now());
  }

  get #all(): readonly Allowed[] {
    return this.#saved.always ?? [];
  }

  /** Whether the user has allowed this for good */
  allows(target: Target): boolean {
    return this.always.some((one) => covers(one, target));
  }

  /** The same. Counts it as a use. */
  use(target: Target): boolean {
    const rule = this.always.find((one) => covers(one, target));
    if (!rule) return false;
    rule.uses++;
    rule.last = new Date().toISOString();
    this.#write();
    return true;
  }

  /** Throws the reason if there can't be such a site. */
  allow({ kind, target: written, repository }: Target): void {
    const target = kind === "site" ? toSite(written) : written;
    if (!target) throw new UserError("site-invalid", written);
    const allowed: Target = { kind, target, ...(repository && { repository }) };
    if (this.always.some((one) => isSameTarget(one, allowed))) return;
    // All sites below one take the place of those that were allowed one by one.
    const others = this.#all.filter((one) => !covers(allowed, one));
    this.#saved.always = [...others, { ...allowed, since: new Date().toISOString(), uses: 0, last: null }];
    this.#write();
  }

  takeBack(target: Target): void {
    this.#saved.always = this.#all.filter((one) => !isSameTarget(one, target));
    this.#write();
  }

  /** What the user has opened for commands: in a conversation, and for good in the repositories at these places */
  openedFor(chatId: string, places: string[]): Target[] {
    const here = (this.#saved.conversations[chatId] ?? []).flatMap((scope) => openedBy(scope) ?? []);
    const always = this.#in(places).filter(({ kind }) => kind !== "command");
    return [...here, ...always.map(({ kind, target }) => ({ kind, target }))];
  }

  /** The commands that the user lets run outside of the sandbox in a repository */
  commandsFor(place: string): string[] {
    return this.#in([place]).flatMap(({ kind, target }) => (kind === "command" ? target : []));
  }

  #in(places: string[]): Allowed[] {
    return this.always.filter(({ repository }) => repository !== undefined && places.includes(repository));
  }

  /** What the user wants to be asked about each time, in the order in which they have said so */
  get asked(): readonly ShownAsked[] {
    return this.#saved.asked ?? [];
  }

  mustAsk(question: Question): boolean {
    return mustAsk(this.asked, question);
  }

  ask({ kind, target }: AlwaysAsked): void {
    if (this.asked.some((one) => one.kind === kind && one.target === target)) return;
    this.#saved.asked = [...this.asked, { kind, target, since: new Date().toISOString() }];
    this.#write();
  }

  askNoMore({ kind, target }: AlwaysAsked): void {
    this.#saved.asked = this.asked.filter((one) => one.kind !== kind || one.target !== target);
    this.#write();
  }

  #write(): void {
    writeJson(this.#path, this.#saved);
  }
}
