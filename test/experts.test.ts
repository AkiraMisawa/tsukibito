import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import { app, azure, createChat, FIRST, home, ORIGIN, post, restartWith, watchUntil } from "./harness.ts";

const MANAGER = "あなたは「tsukibito」です";
const EXPERT = "あなたは「在庫担当」です";

function writeExpert(path: string, content: string) {
  const target = join(home, "experts", path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function addStockExpert(settings = "") {
  writeExpert(
    "stock/EXPERT.md",
    `---\nname: 在庫担当\ndescription: 在庫の調査\n${settings}---\n\n倉庫は2つある。\n`,
  );
  writeExpert("stock/knowledge/index.md", "- [りんご](apple.md): 数え方\n");
  writeExpert("stock/knowledge/apple.md", "りんごは箱で数える\n");
}

async function get<T>(path: string): Promise<T> {
  return (await app.request(ORIGIN + path)).json() as Promise<T>;
}

async function requests(query = ""): Promise<ChatSummary[]> {
  const chats = await get<ChatSummary[]>(`/api/chats?${new URLSearchParams({ q: query })}`);
  return chats.filter(({ request }) => request);
}

/** 条件に合う依頼が一覧に出るまで待つ。 */
async function requestThat(matches: (chat: ChatSummary) => boolean): Promise<ChatSummary> {
  for (;;) {
    const found = (await requests()).find(matches);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const sentTo = (who: string) => azure.requests.filter(({ body }) => JSON.stringify(body).includes(who));

test("tsukibitoが専門家に頼み、専門家は知識を使い、書き足して答える", async () => {
  addStockExpert();
  const path = (name: string) => join(home, "experts", "stock", "knowledge", name);
  await restartWith({
    words: ["りんごは", "3箱です"],
    calls: [
      { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "りんごの数", message: "りんごはいくつ?" } },
      { by: EXPERT, name: "view", args: { path: path("apple.md") } },
      { by: EXPERT, name: "create", args: { path: path("pear.md"), file_text: "梨は袋で数える\n" } },
      { by: EXPERT, name: "finish_request", args: { conclusion: "りんごは3箱" } },
    ],
  });

  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "りんごを数えて", model: FIRST });

  // 書き込みの確認は、専門家との会話に出る。頼んだ会話の画面からも答えられるよう、一覧にも載る。
  const asking = await requestThat(({ request }) => request!.state === "waiting");
  expect(asking).toMatchObject({
    title: "りんごの数",
    request: { expert: "stock", askedBy: { chatId: id }, approvals: [{ content: "梨は袋で数える\n" }] },
  });
  expect(existsSync(path("pear.md"))).toBe(false);
  await post(`/api/chats/${asking.id}/approvals/${asking.request!.approvals[0]!.id}`, { decision: "once" });

  const { messages } = await watchUntil(id, (s) => !s.running && s.messages.length === 3);
  expect(messages.map(({ role, text }) => [role, text])).toEqual([
    ["user", "りんごを数えて"],
    ["request", "りんごの数"],
    ["assistant", "りんごは3箱です"],
  ]);
  expect(messages[1]!.id).toBe(asking.request!.askedBy!.callId);
  // Windowsでは、SDKが改行をCRLFにして新しいファイルを書く。
  expect(readFileSync(path("pear.md"), "utf8").trimEnd()).toBe("梨は袋で数える");
  expect((await requests("3箱 りんごの数"))[0]).toMatchObject({
    id: asking.id,
    request: { state: "done", conclusion: "りんごは3箱", approvals: [] },
  });

  const first = JSON.stringify(sentTo(EXPERT)[0]!.body);
  expect(first).toContain("倉庫は2つある");
  expect(first).toContain("[りんご](apple.md)");
  expect(JSON.stringify(sentTo(EXPERT)[1]!.body)).toContain("りんごは箱で数える");
  expect(JSON.stringify(sentTo(MANAGER).at(-1)!.body)).toContain("状態: 完了");
});

test("専門家と直接話せる。起動し直しても続き、利用者が完了にできる", async () => {
  addStockExpert();
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "梨はある?", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);
  expect(sentTo(EXPERT)).toHaveLength(1);
  expect(await requests()).toMatchObject([{ title: "梨はある?", request: { state: "waiting" } }]);

  await restartWith({ words: ["はい"] });
  await post(`/api/chats/${id}/finish`, {});
  expect(await requests()).toMatchObject([{ request: { state: "done" } }]);

  await post(`/api/chats/${id}/messages`, { text: "続きです", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 4);
  expect(sentTo(EXPERT)).toHaveLength(1);
  expect(await requests()).toMatchObject([{ request: { state: "waiting" } }]);
});

test("書き換えの確認には、変わる所が出る。依頼の間は許可にすると、続きは尋ねない", async () => {
  addStockExpert();
  const path = join(home, "experts", "stock", "knowledge", "apple.md");
  const edit = (old_str: string, new_str: string) => ({ name: "edit", args: { path, old_str, new_str } });
  await restartWith({ words: ["はい"], calls: [edit("箱で", "袋で"), edit("袋で", "個で")] });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "直して", model: FIRST });
  const { approvals } = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(approvals[0]!.content).toMatch(/^@@.*\n-りんごは箱で数える\n\+りんごは袋で数える/);
  await post(`/api/chats/${id}/approvals/${approvals[0]!.id}`, { decision: "session" });
  await watchUntil(id, (s) => !s.running);
  expect(readFileSync(path, "utf8")).toBe("りんごは個で数える\n");
});

test("専門家は、許された場所の外を読み書きできない", async () => {
  addStockExpert("folders: [../../shared]\n");
  mkdirSync(join(home, "shared"));
  writeFileSync(join(home, "shared", "memo.txt"), "共有のメモ");
  writeFileSync(join(home, "secret.txt"), "見せない中身");
  // 中に見えて外を指すリンク。Windowsでは権限がなくても作れるjunctionになる。
  symlinkSync(home, join(home, "experts", "stock", "knowledge", "link"), "junction");
  const expert = join(home, "experts", "stock");
  await restartWith({
    words: ["はい"],
    calls: [
      { name: "view", args: { path: join(home, "shared", "memo.txt") } },
      { name: "view", args: { path: join(home, "secret.txt") } },
      { name: "view", args: { path: join(expert, "knowledge", "link", "secret.txt") } },
      { name: "create", args: { path: join(expert, "knowledge", "link", "new.txt"), file_text: "x" } },
      { name: "create", args: { path: join(home, "shared", "new.txt"), file_text: "x" } },
      { name: "edit", args: { path: join(expert, "EXPERT.md"), old_str: "在庫の調査", new_str: "x" } },
    ],
  });
  const id = await createChat({ expert: "stock" });
  await post(`/api/chats/${id}/messages`, { text: "読んで", model: FIRST });
  await watchUntil(id, (s) => !s.running && s.messages.length === 2);

  const last = JSON.stringify(azure.requests.at(-1)!.body);
  expect(last).toContain("共有のメモ");
  expect(last).not.toContain("見せない中身");
  expect(existsSync(join(home, "shared", "new.txt"))).toBe(false);
  expect(existsSync(join(home, "new.txt"))).toBe(false);
  expect(readFileSync(join(expert, "EXPERT.md"), "utf8")).toContain("在庫の調査");
});

test("tsukibitoが作った下書きは、許可したときだけ専門家になる", async () => {
  const draft = {
    id: "stock",
    name: "在庫担当",
    description: "在庫の調査",
    instructions: "倉庫は2つある。",
    skills: [{ name: "count", description: "数えるとき", body: "箱を数える" }],
    knowledge: [{ name: "index", body: "- まだない" }],
  };
  const save = { name: "save_expert", args: draft };
  await restartWith({ words: ["はい"], calls: [save, save, save] });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "在庫担当を作って", model: FIRST });

  const refused = await watchUntil(id, (s) => s.approvals.length > 0);
  expect(refused.approvals[0]!.content).toContain("■ skills/count/SKILL.md");
  await post(`/api/chats/${id}/approvals/${refused.approvals[0]!.id}`, { decision: "deny" });
  const again = await watchUntil(
    id,
    (s) => s.approvals.length > 0 && s.approvals[0]!.id !== refused.approvals[0]!.id,
  );
  expect(await get("/api/experts")).toEqual([]);
  await post(`/api/chats/${id}/approvals/${again.approvals[0]!.id}`, { decision: "once" });

  await watchUntil(id, (s) => !s.running);
  expect(await get("/api/experts")).toMatchObject([{ id: "stock", name: "在庫担当", problem: null }]);
  // 3回目は、既にいるので尋ねずに断る。
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("既にいます");

  // 作った専門家と、すぐに話せる。
  const direct = await createChat({ expert: "stock" });
  await post(`/api/chats/${direct}/messages`, { text: "お願い", model: FIRST });
  await watchUntil(direct, (s) => !s.running && s.messages.length === 2);
  expect(JSON.stringify(sentTo(EXPERT)[0]!.body)).toContain("数えるとき");
});

test("頼んだ会話を止めると、専門家も止まる", async () => {
  addStockExpert();
  await restartWith({
    words: ["あ", "い", "う", "え", "お"],
    delayMs: 1000,
    calls: [
      { by: MANAGER, name: "ask_expert", args: { expert: "stock", title: "長い仕事", message: "お願い" } },
    ],
  });
  const id = await createChat();
  await post(`/api/chats/${id}/messages`, { text: "お願い", model: FIRST });
  await requestThat(({ request }) => request!.state === "working");
  await post(`/api/chats/${id}/stop`, {});
  await requestThat(({ request }) => request!.state === "waiting");
  await watchUntil(id, (s) => !s.running);
});

test("設定を読めない専門家は、理由を付けて一覧に出る", async () => {
  writeExpert("empty/memo.txt", "");
  writeExpert("typo/EXPERT.md", "---\nname: 誤り\n---\n");
  writeExpert("server/EXPERT.md", "---\nname: 鯖\ndescription: x\nmcpServers: [nothing]\n---\n");
  expect(await get<Expert[]>("/api/experts")).toMatchObject([
    { id: "empty", problem: "empty/EXPERT.md がありません" },
    { id: "server", problem: expect.stringContaining("nothing") },
    { id: "typo", problem: expect.stringContaining("description") },
  ]);
});
