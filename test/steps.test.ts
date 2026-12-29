import { expect, test } from "vitest";
import type { ChatState, ChatSummary } from "../shared/chat.ts";
import type { Call } from "./fake-azure.ts";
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

test("the steps stand in the conversation where they were named", { tags: ["REQ-8"] }, async () => {
  addExpert("stock", "Stock");
  const more = ["Weigh them", "Add it"];
  const draw = { by: STOCK, name: "draw_graph", args: { title: "Totals", url: "https://example.com/totals" } };
  /** Makes the first call wait for what the user says */
  const upon = (by: string, [first, ...others]: object[]) => [{ ...first, by }, ...others] as Call[];
  await restartWith({
    words: ["Noted"],
    calls: [
      [show(0, NAMES), draw],
      [show(1, NAMES), look],
      upon("The one of today", [show(2), look]),
      upon("Weigh them, too", [show(0, more), look]),
      upon("Weigh them, too", [finish]),
      upon("Do it again", [show(1, more), look]),
    ],
  });
  const id = await createChat({ expert: "stock" });
  const said = ({ messages }: ChatState) =>
    messages.map(({ role, text, steps }) => (steps ? `${steps.done} of ${steps.names.join(", ")}` : `${role}: ${text}`));
  const see = async () => said(await watchUntil(id, ({ running }) => !running));
  const all = NAMES.join(", ");

  // They are there while something beside them still waits.
  await post(`/api/chats/${id}/messages`, { text: "Compare the lists", model: FIRST });
  const asking = await watchUntil(id, ({ approvals, messages }) => approvals.length > 0 && messages.length > 1);
  expect(said(asking)).toEqual(["user: Compare the lists", `0 of ${all}`]);
  await post(`/api/chats/${id}/approvals/${asking.approvals[0]!.id}`, { decision: "deny" });
  expect(await see()).toEqual(["user: Compare the lists", `1 of ${all}`, "assistant: Noted"]);

  // They stay at their place while the work goes on.
  await talk(id, "The one of today");
  const first = ["user: Compare the lists", `2 of ${all}`, "assistant: Noted"];
  const second = [...first, "user: The one of today", "assistant: Noted"];
  expect(await see()).toEqual(second);

  // What the user wants besides has steps of its own, and so has what comes after the end.
  await talk(id, "Weigh them, too");
  const third = [...second, "user: Weigh them, too", "2 of Weigh them, Add it", "assistant: Noted"];
  expect(await see()).toEqual(third);
  await talk(id, "Do it again");
  const fourth = [...third, "user: Do it again", "1 of Weigh them, Add it", "assistant: Noted"];
  expect(await see()).toEqual(fourth);
  await restartWith({ words: ["Noted"] });
  expect(await see()).toEqual(fourth);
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
