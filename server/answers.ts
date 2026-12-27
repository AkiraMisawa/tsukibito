import { createHash } from "node:crypto";
import { z } from "zod";
import { verdicts, type Check } from "../shared/reviews.ts";
import type { Standard } from "../shared/standards.ts";

/** What a model has to say about the architecture and the standards */
export const findingFields = {
  structure: z
    .string()
    .min(1)
    .optional()
    .describe("What the change does to the architecture, for the user: which parts it touches, what becomes of their jobs, their dependencies and what they make public, and whether that fits the design. Two to four sentences"),
  standards: z
    .array(
      z.strictObject({
        line: z.string().describe("Its code, such as 3fa91c"),
        verdict: z.enum(verdicts).describe("unrelated if the change has nothing to do with it"),
        reason: z.string().min(1).describe("One sentence: what you looked at and what you found"),
      }),
    )
    .optional()
    .describe("An answer to every line of the standards"),
};

type Answer = { line: string; verdict: NonNullable<Check["verdict"]>; reason: string };

export function toChecks(standards: Standard[]): Check[] {
  return standards.flatMap(({ id, name: standard, items }) =>
    items.map((item): Check => ({ id, standard, item, verdict: null, reason: "" })),
  );
}

/** Stays the same as long as the line does, unlike a number. */
export function codeOf({ id, item }: Pick<Check, "id" | "item">): string {
  return createHash("sha256").update(`${id}\n${item}`).digest("hex").slice(0, 6);
}

export function listChecks(checks: Check[]): string {
  return checks
    .flatMap((check, index) => [
      ...(check.id === checks[index - 1]?.id ? [] : [`## ${check.standard} (id: ${check.id})`]),
      `- ${codeOf(check)}: ${check.item}${check.verdict ? ` (answered: ${check.verdict})` : ""}`,
    ])
    .join("\n");
}

export function withAnswers(checks: Check[], answers: Answer[] = []): Check[] {
  const given = new Map(answers.map(({ line, ...answer }) => [line, answer]));
  const codes = checks.map(codeOf);
  const unknown = [...given.keys()].filter((line) => !codes.includes(line));
  if (unknown.length > 0) throw new Error(`There is no line ${unknown.join(", ")} in the standards`);
  return checks.map((check, index) => ({ ...check, ...given.get(codes[index]!) }));
}

/** Throws what is still to be answered. */
export function requireAnswers(structure: string | undefined, checks: Check[]): void {
  const open = checks.filter(({ verdict }) => !verdict);
  const missing = [...(structure ? [] : ["structure"]), ...(open.length > 0 ? [listChecks(open)] : [])];
  if (missing.length > 0) throw new Error(`Nothing was taken. Answer these, too:\n${missing.join("\n")}`);
}
