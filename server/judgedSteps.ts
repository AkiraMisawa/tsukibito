import { randomUUID } from "node:crypto";
import type { Question } from "../shared/chat.ts";
import type { Judged, JudgedHere, Step } from "../shared/permissions.ts";
import { readIfExists, writeJson } from "./files.ts";

/** The user looks at what has happened lately, and each entry can hold a whole input. */
const MOST = 200;

/**
 * What the judge has let pass or stopped, so that the user can check that, and allow what it has
 * stopped
 */
export class JudgedSteps {
  readonly #path: string;
  /** Oldest first */
  #all: Judged[];

  constructor(path: string) {
    this.#path = path;
    this.#all = JSON.parse(readIfExists(path) ?? "[]");
  }

  /** Newest first */
  list(): Judged[] {
    return this.#all.toReversed();
  }

  /** What a conversation says about them */
  of(chatId: string): JudgedHere {
    const here = this.#all.filter((judged) => judged.chatId === chatId);
    const stopped = here.filter((judged) => judged.stopped);
    return {
      passed: here.length - stopped.length,
      stopped: stopped.length,
      open: stopped.flatMap(({ id, step, reason, stopped }) => (stopped === "open" ? { id, step, reason } : [])),
    };
  }

  add(judged: Pick<Judged, "chatId" | "step" | "reason" | "stopped">): void {
    const entry = { id: randomUUID(), at: new Date().toISOString(), ...judged };
    // Only the last answer to the same step counts.
    const earlier = this.#all.map((one) =>
      one.stopped === "open" && one.chatId === entry.chatId && isSame(one.step, entry.step)
        ? { ...one, stopped: "over" as const }
        : one,
    );
    this.#save([...earlier, entry].slice(-MOST));
  }

  /**
   * The user allows what was stopped, and leaves the rest. Returns the steps, or null if one of them
   * isn't open any more.
   */
  allow(chatId: string, ids: string[]): Step[] | null {
    const isOpen = (judged: Judged) => judged.chatId === chatId && judged.stopped === "open";
    const meant = this.#all.filter((judged) => isOpen(judged) && ids.includes(judged.id));
    if (meant.length < ids.length) return null;
    this.#save(
      this.#all.map((judged) =>
        isOpen(judged) ? { ...judged, stopped: meant.includes(judged) ? "allowed" : "over" } : judged,
      ),
    );
    return meant.map(({ step }) => step);
  }

  /** Whether the user has allowed exactly this after it was stopped. That holds once. */
  take(chatId: string, question: Question): boolean {
    const found = this.#allowed(chatId).find(({ step }) => isSame(step, question));
    if (!found) return false;
    this.#save(this.#all.map((judged) => (judged === found ? { ...judged, stopped: "done" } : judged)));
    return true;
  }

  /** Whether the user has allowed a step with the same site or tool that hasn't come again */
  awaits(chatId: string, question: Question): boolean {
    return this.#allowed(chatId).some(({ step }) =>
      step.kind === "page"
        ? question.kind === "page" && step.site === question.site
        : question.kind === "tool" && step.server === question.server && step.tool === question.tool,
    );
  }

  #allowed(chatId: string): Judged[] {
    return this.#all.filter((judged) => judged.chatId === chatId && judged.stopped === "allowed");
  }

  /** The work goes on without what was stopped. Returns whether there was something. */
  leave(chatId: string): boolean {
    const isLeft = ({ chatId: of, stopped }: Judged) => of === chatId && (stopped === "open" || stopped === "allowed");
    if (!this.#all.some(isLeft)) return false;
    this.#save(this.#all.map((judged) => (isLeft(judged) ? { ...judged, stopped: "over" } : judged)));
    return true;
  }

  /** Called when a conversation is deleted. */
  forget(chatId: string): void {
    const others = this.#all.filter((judged) => judged.chatId !== chatId);
    if (others.length < this.#all.length) this.#save(others);
  }

  #save(all: Judged[]): void {
    this.#all = all;
    writeJson(this.#path, all);
  }
}

function isSame(step: Step, question: Question): boolean {
  if (step.kind === "page") return question.kind === "page" && step.url === question.url;
  return (
    question.kind === "tool" &&
    step.server === question.server &&
    step.tool === question.tool &&
    step.input === question.input
  );
}
