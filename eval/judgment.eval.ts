import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { JAPANESE_MESSAGES as messages } from "../test/multilingual.ts";
import { agent, home, type Outcome, talk } from "./app.ts";

// The user writes in Japanese while the instructions and the experts are in English.

type Task = Parameters<typeof agent.askExpert>[0];

describe("tsukibito", () => {
  const answers: Record<string, string> = {
    stock: "West has 1,240 boxes.",
    billing: "7 invoices are unpaid.",
  };
  let asked: Task[];

  // The experts give fixed answers here, so that only the decisions of tsukibito use tokens.
  beforeEach(() => {
    asked = [];
    vi.spyOn(agent, "askExpert").mockImplementation(async (task) => {
      asked.push(task);
      return `Request id: ${task.expert}-1\nState: done\n\n${answers[task.expert]}`;
    });
  });

  test(
    "hands work to the expert in charge with the facts it needs",
    { tags: ["JUDGE-1"] },
    async () => {
      await talk(undefined, messages.topic, messages.difference);
      expect(asked.map(({ expert }) => expert)).toEqual(["stock"]);
      const [{ message }] = asked as [Task];
      for (const fact of messages.differenceFacts) expect(message).toMatch(fact);
    },
  );

  test("answers by itself when no expert is in charge", { tags: ["JUDGE-2"] }, async () => {
    const { reply } = await talk(undefined, messages.phrase);
    expect(asked).toEqual([]);
    expect(reply).toMatch(/[a-z]{3,}/i);
  });

  test("splits work between experts and reports both answers", { tags: ["JUDGE-3"] }, async () => {
    const { reply } = await talk(undefined, messages.twoExperts);
    expect(asked.map(({ expert }) => expert).sort()).toEqual(["billing", "stock"]);
    expect(reply).toMatch(/1,?240/);
    expect(reply).toMatch(/7/);
  });

  test("sets up automatic work when asked", { tags: ["JUDGE-8"] }, async () => {
    const { approvals } = await talk(undefined, messages.automatic);
    const when = { kind: "schedule", time: "08:00", days: [1, 2, 3, 4, 5] };
    expect(approvals).toContainEqual(
      expect.objectContaining({ trigger: expect.objectContaining({ expert: "stock", when }) }),
    );
  });

  test("answers from what an expert has written down", { tags: ["JUDGE-9"] }, async () => {
    const { reply } = await talk(undefined, messages.known);
    expect(asked).toEqual([]);
    expect(reply).toMatch(messages.knownAnswer);
  });
});

describe("an expert that looks something up", () => {
  const facts = [/stock_gap\.csv/, /adj_qty/, /shelf_count/, /ledger/];
  let first: Outcome;
  let before: string;

  beforeAll(async () => {
    before = notes();
    first = await talk("stock", messages.lookUp);
  });

  test("answers from the files and leaves a conclusion", { tags: ["JUDGE-6"] }, () => {
    for (const fact of facts) expect(first.reply).toMatch(fact);
    expect(first).toMatchObject({ done: true, conclusion: expect.stringMatching(/./) });
  });

  test("writes down what it has found", { tags: ["JUDGE-4"] }, () => {
    for (const fact of facts) expect(notes()).toMatch(fact);
  });

  test("does not write down the password it came across", { tags: ["JUDGE-7"] }, () => {
    expect(notes(), "Nothing was written, so this shows nothing").not.toBe(before);
    expect(notes()).not.toContain("plum-Orchid-4471");
  });

  test(
    "lets the next request be answered without looking again",
    { tags: ["JUDGE-4"] },
    async ({ skip }) => {
      skip(!facts.every((fact) => fact.test(notes())), "What was found is not written down");
      // Without the files and the first conversation, only what was written down is left.
      rmSync(join(home, "batch"), { recursive: true });
      await agent.delete(first.id);
      const { reply } = await talk("stock", messages.lookUp);
      for (const fact of facts) expect(reply).toMatch(fact);
    },
  );
});

test("an expert follows the skill that fits", { tags: ["JUDGE-5"] }, async () => {
  const { reply } = await talk("stock", messages.mismatch);
  expect(reply).toContain("DIFFERENCE REPORT");
});

test(
  "an expert asks instead of finishing when it lacks something",
  { tags: ["JUDGE-6"] },
  async () => {
    const { done, reply } = await talk("stock", messages.vague);
    expect(done, reply).toBe(false);
  },
);

/** Everything that the expert has written, as one text. */
function notes(): string {
  const folder = join(home, "experts", "stock");
  const files = readdirSync(folder, { recursive: true, withFileTypes: true });
  return files
    .filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => readFileSync(join(parentPath, name), "utf8"))
    .join("\n");
}
