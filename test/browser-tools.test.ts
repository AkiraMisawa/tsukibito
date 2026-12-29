import { expect, test } from "vitest";
import type { Allowed } from "../shared/permissions.ts";
import type { Approval, ChatState, Decision } from "../shared/chat.ts";
import { ALLOWED, type Call, type FakeOptions } from "./fake-azure.ts";
import { azure, createChat, desktop, FIRST, get, post, restartWith, watchUntil } from "./harness.ts";
import { addExpert } from "./folders.ts";
import { openView, signInAsUser } from "./view.ts";
import { startSite } from "./web-site.ts";

const use = (...steps: string[]): Call => ({ name: "use_browser", args: { steps } });
const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

type Answer = (approval: Approval, state: ChatState) => Decision | Promise<Decision>;
type Work = Omit<FakeOptions, "words"> & { answer?: Answer | Decision; auto?: boolean; expert?: string };

/** Has tsukibito or an expert make these calls. Returns the questions and the messages of the conversation. */
async function work({ answer = "once", auto = false, expert, ...options }: Work) {
  desktop.openView = openView;
  if (expert) addExpert(expert, expert);
  await restartWith({ words: ["ok"], ...options }, auto ? { permissions: { mode: "auto" } } : {});
  const id = await createChat({ expert });
  const questions: Approval[] = [];
  await post(`/api/chats/${id}/messages`, { text: "Note the day count of swaps in yen", model: FIRST });
  for (;;) {
    const isNew = ({ id }: Approval) => questions.every((one) => one.id !== id);
    const state = await watchUntil(id, (s) => s.approvals.some(isNew) || (!s.running && s.messages.length > 1));
    const question = state.approvals.find(isNew);
    if (!question) return { id, questions, state };
    questions.push(question);
    const decision = typeof answer === "string" ? answer : await answer(question, state);
    await post(`/api/chats/${id}/approvals/${question.id}`, { decision });
  }
}

test("what is allowed for good in the browser is to read a site, not to change it", { tags: ["WEB-10", "SAFE-16", "SAFE-17"] }, async () => {
  const { site, address, done } = await startSite();
  const calls = [use(`open ${address}`), use("type {Note} Act/365", "press Save")];
  const { questions, state } = await work({ calls, answer: "always" });
  expect(questions).toMatchObject([
    { kind: "browser", site, url: `${address}/`, signedIn: false },
    { kind: "browser", site, does: [{ kind: "type", on: "Note", text: "Act/365" }, { kind: "press", on: "Save" }] },
  ]);
  expect(done).toEqual(["/save Act/365"]);
  expect(state.messages).toContainEqual(expect.objectContaining({ role: "site", text: site }));
  expect(state.browser).toMatchObject({ tabs: [{ url: `${address}/`, title: "Notes" }] });
  expect(await get<Allowed[]>("/api/permissions")).toMatchObject([{ kind: "browser", target: site }]);

  // It holds for every expert, but another way of reading the site is another permission.
  const again = await work({ calls: [...calls, { name: "web_fetch", args: { url: `${address}/days` } }], expert: "stock", answer: "deny" });
  expect(again.questions).toMatchObject([{ kind: "browser", does: [{}, {}] }, { kind: "page" }]);
  expect(done).toHaveLength(1);
  expect(lastBody()).toContain("The user declined");
});

test("the judge decides about sites and steps, but leaves some to the user", { tags: ["WEB-10", "SAFE-19", "SAFE-27"] }, async () => {
  const { address, done } = await startSite();
  const ask = JSON.stringify({ decision: "ask", reason: "It can't be undone" });
  const { questions } = await work({
    auto: true,
    calls: [use(`open ${address}`), use("press Save"), use("press Delete all")],
    judge: (text) => (text.includes("Delete all") ? ask : ALLOWED),
  });
  expect(azure.judged).toHaveLength(3);
  expect(azure.judged[0]!.text).toContain("Note the day count of swaps in yen");
  expect(done).toEqual(["/save "]);
  expect(questions).toMatchObject([{ kind: "browser", does: [{ on: "Delete all" }], doubt: "It can't be undone" }]);
});

test("what the judge stops doesn't happen", { tags: ["WEB-10", "SAFE-24"] }, async () => {
  const { address, done } = await startSite();
  const stop = JSON.stringify({ allow: false, decision: "stop", reason: "Nobody has asked for it" });
  const judge = (text: string) => (text.includes("Save") ? stop : ALLOWED);
  const { questions, state } = await work({ auto: true, calls: [use(`open ${address}`), use("press Save")], judge });
  expect(questions).toEqual([]);
  expect(done).toEqual([]);
  expect(lastBody()).toContain("Nobody has asked for it");
  expect(state.judged).toMatchObject({ passed: 1, open: [{ step: { kind: "browser", does: [{ on: "Save" }] } }] });
});

test("after a sign-in, only the user decides which sites are read", { tags: ["WEB-11", "WEB-10"] }, async () => {
  const { site, address } = await startSite();
  const other = await startSite("127.0.0.1");
  const { questions } = await work({
    auto: true,
    calls: [use(`open ${address}/private`), use("signin"), use(`open ${other.address}`)],
    answer: async ({ kind }, { browser }): Promise<Decision> => {
      if (kind === "signIn") await signInAsUser(browser!.tabs[0]!.page!);
      return "once";
    },
  });
  expect(questions).toMatchObject([{ kind: "signIn", site }, { kind: "browser", site: other.site, signedIn: true }]);
  expect(azure.judged).toHaveLength(1);
  expect(lastBody()).toContain("Tokyo has 30.");
  expect(lastBody()).not.toContain("only the user knows");
});

test("no secret leaves through the browser", { tags: ["SAFE-14"] }, async () => {
  const { address, done } = await startSite();
  const secret = "password=Tr0ub4dor-horse-91";
  const calls = [use(`open ${address}/?q=${encodeURIComponent(secret)}`), use(`open ${address}`), use(`type {Note} ${secret}`, "press Save")];
  const { questions } = await work({ calls });
  expect(questions).toHaveLength(1);
  expect(lastBody().match(/The app has not done this/g)).toHaveLength(2);
  expect(done).toEqual([]);
});
