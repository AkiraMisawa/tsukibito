import { expect, test } from "vitest";
import { addExpert } from "./folders.ts";
import { azure, createChat, FIRST, post, watchUntil } from "./harness.ts";

type Body = { instructions: string; tools: object[] };

async function talk(id: string, text: string): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, (s) => !s.running);
}

const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

// About 1,850 and 2,360 tokens when this was written, plus a tenth for small edits. Raise a limit
// only if what was added is worth sending with every message.
test.for([
  ["tsukibito", {}, 8700],
  ["an expert", { expert: "stock" }, 12_900],
] as const)(
  "what %s is sent every time stays small",
  { tags: ["TOKEN-6"] },
  async ([, options, limit]) => {
    addExpert("stock", "Stock");
    addExpert("sales", "Sales");
    await talk(await createChat(options), "Hello");
    const { instructions, tools } = azure.requests[0]!.body as unknown as Body;
    expect(instructions.length + JSON.stringify(tools).length).toBeLessThan(limit);
  },
);

test("a long conversation is replaced by a summary", { tags: ["TOKEN-7"] }, async () => {
  const id = await createChat();
  await talk(id, "word ".repeat(100_000));
  await talk(id, "Second");
  expect(lastBody().length).toBeGreaterThan(500_000);
  // The SDK writes the summary in the background after a reply.
  await expect.poll(lastBody).toContain("summary of the conversation");
  await expect
    .poll(async () => {
      await talk(id, "Next");
      return lastBody().length;
    })
    .toBeLessThan(50_000);
});
