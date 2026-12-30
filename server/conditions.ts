import { randomUUID } from "node:crypto";
import { isWanted, standingOf, type Condition, type ConditionList, type Evidence, type Standing, type Verification } from "../shared/conditions.ts";
import type { ComparedCopy } from "./copyWatch.ts";
import { UserError } from "./errors.ts";
import type { Requests } from "./requests.ts";

/** More are no help to anybody who has to read them. */
const MOST = 20;

/** What has to hold before the work of a request counts as done. The requests themselves keep it. */
export class Conditions {
  readonly #requests: Requests;
  readonly #onChange: (request: string) => void;
  /** Of what whoever works on a request was reminded last, and with which files */
  readonly #reminded = new Map<string, string>();

  /** @param onChange Called with the id of the request whenever they have changed */
  constructor(requests: Requests, onChange: (request: string) => void) {
    this.#requests = requests;
    this.#onChange = onChange;
  }

  of(request: string): ConditionList[] {
    return this.#requests.get(request)?.conditions ?? [];
  }

  /** Those of the work that goes on */
  current(request: string): ConditionList | undefined {
    return this.of(request).find(({ over }) => !over);
  }

  /** How many the user wants, and how many of these are verified. undefined if there are none */
  count(request: string): { count: number; all: number } | undefined {
    const wanted = this.current(request)?.conditions.filter(isWanted) ?? [];
    if (wanted.length === 0) return undefined;
    return { count: wanted.filter((condition) => !isOpen(condition)).length, all: wanted.length };
  }

  /**
   * Whoever works on a request names some, or says of others how they will verify them, unless the
   * user has said how. The text of one can't change here, none goes away, and what the user has
   * dropped doesn't come back.
   */
  name(request: string, named: Omit<Condition, "id">[]): ConditionList {
    const list = this.current(request) ?? { id: randomUUID(), conditions: [] };
    const conditions = [...list.conditions];
    for (const { how, isUsersWay, from, ...one } of named) {
      const what = inOneLine(one.what);
      const index = conditions.findIndex((condition) => condition.what === what);
      if (index === -1) conditions.push({ id: randomUUID(), what, how, isUsersWay, from });
      else if (!conditions[index]!.isUsersWay) conditions[index] = { ...conditions[index]!, how, isUsersWay };
    }
    if (conditions.filter(isWanted).length > MOST) throw new Error(`Name at most ${MOST}. Keep to what matters most`);
    // What they get back shows them what the user has changed, too.
    return this.#set(request, { ...list, conditions, changed: undefined });
  }

  /** The one with this text, for whoever works on the request */
  find(request: string, what: string): Condition {
    const wanted = this.current(request)?.conditions.filter(isWanted) ?? [];
    const found = wanted.find((condition) => condition.what === inOneLine(what));
    if (!found) throw new Error(`There is no such condition. ${describeConditions(wanted)}`);
    return found;
  }

  /** Whoever works on the request has seen whether one holds, or the user, which the others then hear of. */
  addEvidence(request: string, id: string, evidence: Evidence): Condition[] {
    const list = this.current(request)!;
    const conditions = list.conditions.map((one) => {
      return one.id === id ? { ...one, evidence: [...(one.evidence ?? []), evidence] } : one;
    });
    return this.#set(request, { ...list, conditions, changed: evidence.byUser || list.changed }).conditions;
  }

  /**
   * What whoever works on the request hears when they are about to end their answer, although
   * something is different in the copies and not every condition is verified. Once for the same files
   */
  remind(request: string, copies: ComparedCopy[]): string | null {
    const left = this.describeLeft(request);
    if (left === null || !copies.some(({ isChanged }) => isChanged)) return null;
    const now = JSON.stringify([left, copies.map(({ tree }) => tree)]);
    if (this.#reminded.get(request) === now) return null;
    this.#reminded.set(request, now);
    return `${left}\nIf you need something else first, begin your answer with what is left`;
  }

  /** What is still to verify before the work counts as done, for whoever says that it is. null if nothing is */
  describeLeft(request: string): string | null {
    const all = this.current(request)?.conditions ?? [];
    if (!all.some(isOpen)) return null;
    return `The work isn't done. ${describeOpen(all)}\nUse verify_condition. If you can't verify one in any way, call ask_about_conditions if you have it, or say in your answer why`;
  }

  forget(request: string): void {
    this.#reminded.delete(request);
  }

  /**
   * Called with the copies of a request as they are now. What was seen while something in them was
   * different doesn't count, until they are as they were then. A copy that is gone says nothing.
   */
  compare(request: string, copies: ComparedCopy[]): void {
    const list = this.current(request);
    if (!list) return;
    const isOutdated = ({ files }: Evidence) =>
      copies.some(({ repository, tree, isChanged }) => (files[repository] === undefined ? isChanged : files[repository] !== tree));
    let hasNews = false;
    const conditions = list.conditions.map((condition) => {
      const last = condition.evidence?.at(-1);
      if (!last || isOutdated(last) === (last.outdated ?? false)) return condition;
      hasNews = true;
      const outdated = isOutdated(last) || undefined;
      return { ...condition, evidence: condition.evidence!.with(-1, { ...last, outdated }) };
    });
    if (hasNews) this.#set(request, { ...list, conditions });
  }

  /** The user wants one more. */
  add(request: string, text: string): void {
    const what = inOneLine(text);
    const list = this.#open(request);
    const same = list.conditions.find((condition) => condition.what === what);
    if (same && isWanted(same)) return;
    if (same) return this.#change(request, same.id, { dropped: undefined });
    const conditions = [...list.conditions, { id: randomUUID(), what, from: { user: true as const } }];
    this.#set(request, { ...list, conditions, changed: true });
  }

  /**
   * The user says it in other words, or wants something else. So it is open again whether it holds,
   * and how to verify it unless they have said that.
   */
  rewrite(request: string, id: string, text: string): void {
    const what = inOneLine(text);
    const same = this.#open(request).conditions.find((condition) => condition.what === what);
    if (same?.id === id) return;
    if (!same) {
      const { how, isUsersWay } = this.#open(request).conditions.find((condition) => condition.id === id) ?? {};
      return this.#change(request, id, { what, ...UNDECIDED, ...(isUsersWay && { how, isUsersWay }), from: { user: true } });
    }
    // It is there already, so this one says nothing more.
    this.add(request, what);
    this.drop(request, id);
  }

  /** The user says how it has to be verified. What was seen in another way doesn't count. Without a text, whoever works on it decides again. */
  verifyBy(request: string, id: string, text: string): void {
    const how = inOneLine(text);
    if (this.#open(request).conditions.some((condition) => condition.id === id && condition.how === how)) return;
    this.#change(request, id, how ? { ...UNDECIDED, how, isUsersWay: true } : UNDECIDED);
  }

  /** The user doesn't want it any more. */
  drop(request: string, id: string): void {
    this.#change(request, id, { dropped: true });
  }

  /** What the user has changed since whoever works on the request has last heard of it. Said only once */
  news(request: string): string | null {
    const list = this.current(request);
    if (!list?.changed) return null;
    this.#set(request, { ...list, changed: undefined });
    return `The user has changed what has to hold before this counts as done. ${describeConditions(list.conditions)}`;
  }

  #open(request: string): ConditionList {
    const list = this.current(request);
    if (!list) throw new UserError("condition-gone", undefined, 404);
    return list;
  }

  #change(request: string, id: string, change: Partial<Condition>): void {
    const list = this.#open(request);
    const index = list.conditions.findIndex((condition) => condition.id === id);
    if (index === -1) throw new UserError("condition-gone", undefined, 404);
    const conditions = list.conditions.with(index, { ...list.conditions[index]!, ...change });
    this.#set(request, { ...list, conditions, changed: true });
  }

  #set(request: string, list: ConditionList): ConditionList {
    const others = this.of(request).filter(({ id }) => id !== list.id);
    this.#requests.set(request, { ...this.#requests.get(request)!, conditions: [...others, list] });
    this.#onChange(request);
    return list;
  }
}

/** What a condition loses that has to be verified in another way */
const UNDECIDED = { how: undefined, isUsersWay: undefined, evidence: undefined };

export const SENT_BACK = "The user hasn't seen this yet, because it isn't verified";

/** What an expert hears when its change goes back */
export function describeSentBack({ conditions }: Verification): string {
  const missing = conditions.length === 0 ? "You have named no conditions. Do that with name_conditions, and verify each" : describeOpen(conditions);
  return `${SENT_BACK}. ${missing}\nIf something is in the way, look for another way, get it with ask_for_access, or call ask_about_conditions if you have it. Then call propose_change again. The user then decides, whatever is left`;
}

export const inOneLine = (text: string) => text.trim().replace(/\s+/g, " ");

const isOpen = (condition: Condition) => isWanted(condition) && standingOf(condition) !== "verified";

/** For whoever has just verified one */
export function describeOpen(all: Condition[]): string {
  const open = all.filter(isOpen);
  return open.length === 0 ? "All conditions are verified" : `Still to verify:\n${open.map(describe).join("\n")}`;
}

/** For whoever works on them */
export function describeConditions(all: Condition[]): string {
  const wanted = all.filter(isWanted);
  if (wanted.length === 0) return "None is left";
  const needsWay = wanted.some(({ how }) => how === undefined);
  const more = needsWay ? "\nSay with name_conditions how you verify those that don't have that yet" : "";
  const own = wanted.some(({ isUsersWay }) => isUsersWay)
    ? "\nIf you can't verify one as the user wants, say so and why. Don't choose another way yourself"
    : "";
  return `They are now:\n${wanted.map(describe).join("\n")}${more}${own}`;
}

const STANDINGS: Record<Standing, string> = {
  open: "",
  outdated: ": verify it again, because the files have changed since",
  failed: ": didn't hold",
  verified: ": verified",
};

const describe = (condition: Condition) => {
  const { what, how, isUsersWay, evidence } = condition;
  const { byUser, outdated, said } = evidence?.at(-1) ?? {};
  const seen = byUser && !outdated ? `, as the user has seen${said ? ` ("${said}")` : ""}` : "";
  return `- ${what}${how ? ` (${isUsersWay ? "as the user wants: " : ""}${how})` : ""}${STANDINGS[standingOf(condition)]}${seen}`;
};
