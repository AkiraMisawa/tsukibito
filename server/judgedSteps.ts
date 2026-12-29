import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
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

  /** Newest first, those of one conversation or of all */
  list(chatId?: string): Judged[] {
    return this.#all.filter((judged) => !chatId || judged.chatId === chatId).toReversed();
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
    const earlier = this.#stopped(entry.chatId).filter(({ step }) => isSame(step, entry.step));
    this.#mark(earlier, "over");
    this.#save([...this.#all, entry].slice(-MOST));
  }

  /**
   * The agent tries something. If exactly that was stopped before, it says in this way that it can't do
   * without it, so it stands below the reply. Returns why it was stopped, or null if it wasn't.
   */
  again(chatId: string, question: Question): string | null {
    const found = this.#stopped(chatId).find(({ step }) => isAgain(step, question));
    if (!found) return null;
    this.#mark([found], "open");
    return found.reason;
  }

  /** The agent does something else after these were stopped. Returns whether that changes anything. */
  skip(chatId: string, ids: string[]): boolean {
    return this.#mark(this.#stopped(chatId).filter(({ id, stopped }) => stopped === "open" && ids.includes(id)), "skipped");
  }

  /** The user allows what was stopped. Returns the steps, or null if one of them can't be allowed any more. */
  allow(chatId: string, ids: string[]): Step[] | null {
    const meant = this.#stopped(chatId).filter(({ id }) => ids.includes(id));
    if (meant.length < ids.length) return null;
    this.#mark(meant, "allowed");
    return meant.map(({ step }) => step);
  }

  /** Whether the user has allowed exactly this after it was stopped. That holds once. */
  take(chatId: string, question: Question): boolean {
    const found = this.#allowed(chatId).find(({ step }) => isSame(step, question));
    return !!found && this.#mark([found], "done");
  }

  /** Whether the user has allowed a step with the same site or tool, or a command, that hasn't come again */
  awaits(chatId: string, question: Question): boolean {
    return this.#allowed(chatId).some(({ step }) => isAlike(step, question));
  }

  #allowed(chatId: string): Judged[] {
    return this.#all.filter((judged) => judged.chatId === chatId && judged.stopped === "allowed");
  }

  /** What the user can still allow */
  #stopped(chatId: string): Judged[] {
    return this.list(chatId).filter(({ stopped }) => stopped === "open" || stopped === "skipped");
  }

  /** The user goes on without what was stopped. Returns whether there was something. */
  leave(chatId: string): boolean {
    return this.#mark([...this.#stopped(chatId), ...this.#allowed(chatId)], "over");
  }

  /** Called when a conversation is deleted. */
  forget(chatId: string): void {
    const others = this.#all.filter((judged) => judged.chatId !== chatId);
    if (others.length < this.#all.length) this.#save(others);
  }

  #mark(some: Judged[], stopped: Judged["stopped"]): boolean {
    if (some.length > 0) this.#save(this.#all.map((one) => (some.includes(one) ? { ...one, stopped } : one)));
    return some.length > 0;
  }

  #save(all: Judged[]): void {
    this.#all = all;
    writeJson(this.#path, all);
  }
}

function isAlike(step: Step, question: Question): boolean {
  switch (step.kind) {
    case "page":
    case "browser":
    case "network":
      return question.kind === step.kind && question.site === step.site;
    case "tool":
      return question.kind === "tool" && question.server === step.server && question.tool === step.tool;
    case "folder":
      return question.kind === "folder" && question.path === step.path;
    case "command":
      return question.kind === "command";
  }
}

function isSame(step: Step, question: Question): boolean {
  if (!isAlike(step, question)) return false;
  if (step.kind === "page") return question.kind === "page" && question.url === step.url;
  if (step.kind === "browser") {
    return question.kind === "browser" && question.url === step.url && isDeepStrictEqual(question.does, step.does);
  }
  if (step.kind === "tool") return question.kind === "tool" && question.input === step.input;
  if (step.kind === "command") return question.kind === "command" && question.command === step.command;
  // The user allows a site or a folder for all commands of the conversation.
  return true;
}

/** Another command could need the same site for something that is fine. */
function isAgain(step: Step, question: Question): boolean {
  if (step.kind !== "network" || question.kind !== "network") return isSame(step, question);
  return question.site === step.site && question.commands.at(-1) === step.commands.at(-1);
}
