import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Blocked } from "../shared/conditions.ts";
import type { Inquiry, InquiryQuestion } from "../shared/inquiries.ts";
import type { Agent } from "./agent.ts";
import type { Tool } from "./engine.ts";
import { readIfExists, writeJson } from "./files.ts";
import { tool } from "./tool.ts";

const MAX_QUESTIONS = 4;
/** More are not a choice but a table. */
const MAX_CHOICES = 5;

// `check` holds the limits, because a schema is sent with every message.
const inquirySchema = z.strictObject({
  questions: z.array(
    z.strictObject({
      question: z.string(),
      options: z.array(
        z.strictObject({
          label: z.string(),
          effect: z.string().optional(),
          values: z.array(z.string()).optional().describe("Its other cells"),
          recommended: z.boolean().optional().describe("Exactly one, in a table any"),
        }),
      ),
      columns: z
        .array(z.string())
        .optional()
        .describe("For a table to pick any rows from: the headers, that of the labels first"),
      reason: z.string().describe("For what you recommend"),
    }),
  ),
});

/** Has the user decide something. The reply ends without waiting for it, because that can take days. */
export function askingTool(agent: Agent): Tool {
  return tool(
    "ask_for_decision",
    "Let the user decide on a card with choices, each with its effect in a line. First find out what you can yourself. Ask together what doesn't depend on another answer, and settle a plan round by round",
    inquirySchema,
    async ({ questions }, { chatId }) => {
      if (questions.length === 0 || questions.length > MAX_QUESTIONS) {
        throw new Error(`Ask 1 to ${MAX_QUESTIONS} questions`);
      }
      questions.forEach(check);
      await agent.ask(chatId, questions);
      return "The user has it on a card, so don't repeat it. End your reply. The answer comes as a message. Until then the card stays, whatever else the user writes. A new card replaces it";
    },
  );
}

/** Throws what the model has to correct. */
function check({ question, options, columns }: InquiryQuestion): void {
  const fail = (reason: string) => {
    throw new Error(`"${question}": ${reason}`);
  };
  if (options.length < 2) fail("Offer at least two options");
  if (options.some(({ label }) => !label.trim())) fail("Every option needs a label");
  if (new Set(options.map(({ label }) => label)).size < options.length) fail("Every label must differ");
  const best = options.filter(({ recommended }) => recommended).length;
  if (columns) {
    if (best === 0) fail("Recommend at least one row");
    if (options.some(({ values = [] }) => values.length !== columns.length - 1)) {
      fail(`Every row needs ${columns.length - 1} values`);
    }
  } else {
    if (best !== 1) fail("Recommend exactly one option");
    if (options.length > MAX_CHOICES) fail(`Offer no more than ${MAX_CHOICES} options, or a table`);
  }
}

/** What the user still has to decide: no more than one card per conversation, so that none is out of date */
export class Inquiries {
  readonly #path: string;
  readonly #open: Map<string, Inquiry>;

  constructor(path: string) {
    this.#path = path;
    this.#open = new Map(Object.entries(JSON.parse(readIfExists(path) ?? "{}")));
  }

  of(chatId: string): Inquiry | undefined {
    return this.#open.get(chatId);
  }

  /** `after` says where the card stands. See `Inquiry` */
  open(chatId: string, asked: InquiryQuestion[] | Blocked, after: Inquiry["after"]): void {
    const about = Array.isArray(asked) ? { questions: asked } : { questions: [], blocked: asked };
    this.#open.set(chatId, { id: randomUUID(), ...about, askedAt: new Date().toISOString(), after });
    this.#save();
  }

  /** The user has looked at a condition themselves. Returns whether the card still asks about others. */
  settle(chatId: string, condition: string): boolean {
    const { blocked, ...inquiry } = this.#open.get(chatId)!;
    const conditions = blocked!.conditions.filter(({ id }) => id !== condition);
    if (conditions.length > 0) this.#open.set(chatId, { ...inquiry, blocked: { ...blocked!, conditions } });
    else this.#open.delete(chatId);
    this.#save();
    return conditions.length > 0;
  }

  /** Whoever goes on with the work of a conversation gets the answer. */
  move(from: string, to: string): void {
    const inquiry = this.#open.get(from);
    if (!inquiry) return;
    const { [from]: _, ...after } = inquiry.after;
    this.#open.delete(from);
    this.#open.set(to, { ...inquiry, after: { ...after, [to]: 0 } });
    this.#save();
  }

  /** Returns whether there was one. */
  close(chatId: string): boolean {
    const found = this.#open.delete(chatId);
    if (found) this.#save();
    return found;
  }

  #save(): void {
    writeJson(this.#path, Object.fromEntries(this.#open));
  }
}
