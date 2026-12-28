import { expect, test } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import { addExpert } from "./folders.ts";
import { azure, createChat, FIRST, get, post, restartWith, watchUntil } from "./harness.ts";

const STOCK = "Instructions for stock";
const NAMES = ["Read the lists", "Compare the totals", "Write it down"];

const show = (done: number, steps?: string[]) => ({ by: STOCK, name: "show_steps", args: { done, steps } });
const look = { by: STOCK, name: "find_requests", args: { words: "pears" } };
const finish = { by: STOCK, name: "finish_request", args: { conclusion: "They differ by 16" } };

const list = () => get<ChatSummary[]>("/api/chats");
const stepsOf = async (id: string) => (await list()).find((chat) => chat.id === id)!.request!.steps;

async function talk(id: string, text: string): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, (state) => !state.running);
}

test("the steps of a request last until it goes on after its end", { tags: ["REQ-8"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["Which list counts?"], calls: [[show(0, NAMES), look], [show(1), look]] });
  const id = await createChat({ expert: "stock" });
  await talk(id, "Compare the lists");
  expect(await stepsOf(id)).toEqual({ names: NAMES, done: 1 });
  // Two calls beside others, and one for the text
  expect(azure.requests).toHaveLength(3);

  // Until it is done, it can go on with them, also after a restart.
  await restartWith({ words: ["They differ."], calls: [[show(9), look], [finish]] });
  expect(await stepsOf(id)).toEqual({ names: NAMES, done: 1 });
  await talk(id, "The one of today");
  expect(await stepsOf(id)).toEqual({ names: NAMES, done: 3 });
  await talk(id, "Thank you");
  expect(await stepsOf(id)).toBeUndefined();
});

test("whoever forgets the names of the steps is told so", { tags: ["REQ-8"] }, async () => {
  addExpert("stock", "Stock");
  await restartWith({ words: ["ok"], calls: [[show(1)]] });
  const id = await createChat({ expert: "stock" });
  await talk(id, "Compare the lists");
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Failed: Name the steps first");
  expect(await stepsOf(id)).toBeUndefined();
});

test("tsukibito can say how far a request is", { tags: ["REQ-8", "REQ-4"] }, async () => {
  addExpert("stock", "Stock");
  const words = { ...look, by: "ask_expert", args: { words: "" } };
  await restartWith({ words: ["Which list counts?"], calls: [[show(1, NAMES), look], [words]] });
  await talk(await createChat({ expert: "stock" }), "Compare the lists");
  await talk(await createChat(), "How far is Stock?");
  const found = JSON.stringify(azure.requests.at(-1)!.body).replaceAll("\\", "");
  expect(found).toContain('"step":{"name":"Compare the totals","number":2,"count":3}');
});
