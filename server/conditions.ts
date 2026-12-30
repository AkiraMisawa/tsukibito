import { randomUUID } from "node:crypto";
import { isWanted, type Condition, type ConditionList } from "../shared/conditions.ts";
import { UserError } from "./errors.ts";
import type { Requests } from "./requests.ts";

/** More are no help to anybody who has to read them. */
const MOST = 20;

/** What has to hold before the work of a request counts as done. The requests themselves keep it. */
export class Conditions {
  readonly #requests: Requests;
  readonly #onChange: (request: string) => void;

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

  /**
   * Whoever works on a request names some, or says of others how they will verify them. The text of
   * one can't change here, none goes away, and what the user has dropped doesn't come back.
   */
  name(request: string, named: Omit<Condition, "id">[]): ConditionList {
    const list = this.current(request) ?? { id: randomUUID(), conditions: [] };
    const conditions = [...list.conditions];
    for (const { how, from, ...one } of named) {
      const what = inOneLine(one.what);
      const index = conditions.findIndex((condition) => condition.what === what);
      if (index === -1) conditions.push({ id: randomUUID(), what, how, from });
      else conditions[index] = { ...conditions[index]!, how };
    }
    if (conditions.filter(isWanted).length > MOST) throw new Error(`Name at most ${MOST}. Keep to what matters most`);
    // What they get back shows them what the user has changed, too.
    return this.#set(request, { ...list, conditions, changed: undefined });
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

  /** The user says it in other words, or wants something else. So it is open again how to verify it. */
  rewrite(request: string, id: string, text: string): void {
    const what = inOneLine(text);
    const same = this.#open(request).conditions.find((condition) => condition.what === what);
    if (same?.id === id) return;
    if (!same) return this.#change(request, id, { what, how: undefined, from: { user: true } });
    // It is there already, so this one says nothing more.
    this.add(request, what);
    this.drop(request, id);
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

const inOneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/** For whoever works on them */
export function describeConditions(all: Condition[]): string {
  const wanted = all.filter(isWanted);
  if (wanted.length === 0) return "None is left";
  const isOpen = wanted.some(({ how }) => how === undefined);
  const more = isOpen ? "\nSay with name_conditions how you verify those that don't have that yet" : "";
  return `They are now:\n${wanted.map(describe).join("\n")}${more}`;
}

const describe = ({ what, how }: Condition) => `- ${what}${how ? ` (${how})` : ""}`;
