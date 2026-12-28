import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { MARK } from "../server/secretGuard.ts";
import type { Approval, ChatState } from "../shared/chat.ts";
import type { ShownSecret } from "../shared/secrets.ts";
import type { Call } from "./fake-azure.ts";
import { startFakeForge, ANSWERS, copies } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import {
  app,
  azure,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  start,
  watchUntil,
} from "./harness.ts";

const PASSWORD = "S3cr3t-Pa55";
const mcpServers = (shop: string) => ({
  shop: {
    command: process.execPath,
    args: [join(import.meta.dirname, "fake-mcp.mjs")],
    // The SDK of Copilot would leave out our checks for tools that only read.
    env: { SHOP: shop, READ_ONLY: "1" },
  },
});

/** Sends a message, allows everything, and returns what was asked and the last state. */
async function talk(id: string, text = "Go"): Promise<{ asked: Approval[]; state: ChatState }> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  const asked: Approval[] = [];
  const isNew = ({ id }: Approval) => !asked.some((one) => one.id === id);
  for (;;) {
    const state = await watchUntil(id, (s) => !s.running || s.approvals.some(isNew));
    const question = state.approvals.find(isNew);
    if (!question) return { asked, state };
    asked.push(question);
    await post(`/api/chats/${id}/approvals/${question.id}`, { decision: "once" });
  }
}

const sent = () => azure.requests.map(({ body }) => JSON.stringify(body));
const lastBody = () => sent().at(-1)!;
const listed = () => get<ShownSecret[]>("/api/secrets");

/** Changes what the user has said about an entry of the list. */
const setHarmless = async (id: string, harmless: boolean) =>
  (await post(`/api/secrets/${id}`, { harmless })).status;

test("no model gets a secret, wherever it comes from", { tags: ["SAFE-13", "SAFE-15"] }, async () => {
  vi.stubEnv("SHOP_PASSWORD", "correct-horse");
  const expert = addExpert("stock", "Stock");
  write("experts/stock/knowledge/shop.md", `# Shop\npassword: ${PASSWORD}\nOpen from nine\n`);
  await restartWith(
    {
      words: ["ok"],
      calls: [
        { name: "view", args: { path: join(expert, "knowledge", "shop.md") } },
        { name: "shop-stock", args: { item: "pears" } },
        // The server answers this with a mistake.
        { name: "shop-stock", args: { item: "broken" } },
      ],
    },
    { mcpServers: mcpServers("${env:SHOP_PASSWORD}") },
  );
  const id = await createChat({ expert: "stock" });
  const { state } = await talk(id, "My token is token=abc123def, go");
  expect(lastBody()).toContain("Open from nine");
  expect(lastBody()).toContain(`3 pears (${MARK})`);
  expect(lastBody()).toContain(`broken: ${MARK}`);
  for (const secret of [PASSWORD, "correct-horse", "abc123def"]) expect(sent().join()).not.toContain(secret);

  // The user still sees what they have written.
  expect(state.messages[0]!.text).toContain("abc123def");
  expect(state.kept).toBe(3);
  const list = await listed();
  expect(list.map(({ kind, how, place }) => [kind, how, place])).toEqual([
    ["variable", "hidden", "SHOP_PASSWORD"],
    ["password", "hidden", "password"],
    ["token", "hidden", "token"],
  ]);
  expect(list[0]).toMatchObject({ chatId: id, title: expect.stringContaining("My token") });
  expect(JSON.stringify(list)).not.toMatch(/correct-horse|abc123def|S3cr3t/);

  // It can be opened again, and says the same.
  await host.stop();
  await start({ mcpServers: mcpServers("${env:SHOP_PASSWORD}") });
  expect((await watchUntil(id, () => true)).kept).toBe(3);
});

test("only the user can say that something is no secret", { tags: ["SAFE-15"] }, async () => {
  const id = await createChat();
  await talk(id, "Use password=abc12345");
  expect(lastBody()).toContain(`password=${MARK}`);
  const [entry] = await listed();
  expect(await setHarmless(entry!.id, true)).toBe(204);
  expect(await setHarmless("unknown", true)).toBe(404);
  await talk(id, "And now?");
  expect(lastBody()).toContain("password=abc12345");
  expect(await listed()).toMatchObject([{ id: entry!.id, harmless: true }]);

  await setHarmless(entry!.id, false);
  await talk(id, "And now?");
  expect(lastBody()).not.toContain("abc12345");

  await app.request(`${ORIGIN}/api/chats/${id}`, { method: "DELETE" });
  expect(await listed()).toEqual([]);
});

test("files with nothing but secrets are not opened", { tags: ["SAFE-12"] }, async () => {
  const expert = addExpert("stock", "Stock");
  write("experts/stock/.env", "GREETING=hello-from-env\n");
  const link = join(expert, "knowledge", "link.md");
  // Windows gives only administrators the right to make one.
  const hasLink = process.platform !== "win32";
  if (hasLink) symlinkSync(join(expert, ".env"), link);
  await restartWith({
    words: ["ok"],
    calls: [
      { name: "view", args: { path: join(expert, ".env") } },
      { name: "view", args: { path: hasLink ? link : join(expert, ".env") } },
    ],
  });
  const id = await createChat({ expert: "stock" });
  const { asked, state } = await talk(id);
  expect(asked).toEqual([]);
  expect(sent().join()).not.toContain("hello-from-env");
  expect(lastBody().match(/usually holds nothing but passwords or keys/g)?.length).toBeGreaterThanOrEqual(2);
  // Both names lead to the same file.
  expect(state.kept).toBe(1);
  const [entry] = await listed();
  expect(entry).toMatchObject({ kind: "file", how: "unread", place: join(expert, ".env") });

  await setHarmless(entry!.id, true);
  await restartWith({ words: ["ok"], calls: [{ name: "view", args: { path: join(expert, ".env") } }] });
  await talk(id);
  expect(lastBody()).toContain("hello-from-env");
});

test("secrets don't leave with anything that needs consent", { tags: ["SAFE-14"] }, async () => {
  const expert = addExpert("stock", "Stock");
  const secret = `password=${PASSWORD}`;
  const calls: Call[] = [
    { name: "web_fetch", args: { url: `https://example.net/?${secret}` } },
    { name: "web_fetch", args: { url: `https://example.net/?q=${encodeURIComponent(secret)}` } },
    { name: "shop-stock", args: { item: secret } },
    { name: "create", args: { path: join(expert, "knowledge", "new.md"), file_text: `# New\n${secret}\n` } },
  ];
  await restartWith({ words: ["ok"], calls }, { mcpServers: mcpServers("North") });
  const id = await createChat({ expert: "stock" });
  const { asked, state } = await talk(id);
  expect(asked).toEqual([]);
  expect(lastBody().match(/The app has not done this/g)?.length).toBeGreaterThanOrEqual(calls.length);
  expect(existsSync(join(expert, "knowledge", "new.md"))).toBe(false);
  expect(state.kept).toBe(1);
  expect(await listed()).toMatchObject([{ kind: "password", how: "stopped", place: "example.net" }]);
});

test("a file isn't saved with the mark in place of the secret", { tags: ["SAFE-13"] }, async () => {
  const expert = addExpert("stock", "Stock");
  const path = write("experts/stock/knowledge/shop.md", `password: ${PASSWORD}\nOpen from nine\n`);
  await restartWith({
    words: ["ok"],
    calls: [
      { name: "view", args: { path } },
      { name: "create", args: { path: join(expert, "knowledge", "copy.md"), file_text: `password: ${MARK}\n` } },
      { name: "edit", args: { path, old_str: "Open from nine", new_str: "Open from ten" } },
    ],
  });
  const { asked } = await talk(await createChat({ expert: "stock" }));
  expect(asked).toMatchObject([{ kind: "write", files: [join("knowledge", "shop.md")] }]);
  expect(existsSync(join(expert, "knowledge", "copy.md"))).toBe(false);
  expect(readFileSync(path, "utf8")).toBe(`password: ${PASSWORD}\nOpen from ten\n`);
});

test("nor is a file of a project, such as a spreadsheet", { tags: ["SAFE-13", "PROJ-34"] }, async () => {
  write("projects/move/PROJECT.md", "---\nname: Move the stock\n---\n");
  const path = write("projects/move/files/shop.md", `password: ${PASSWORD}\nOpen from nine\n`);
  const save = (args: object): Call => ({ name: "save_to_project", args: { kind: "files", ...args } });
  await restartWith({
    words: ["ok"],
    calls: [
      save({ name: "shop.md", content: `password: ${MARK}\nOpen from ten\n`, replace: true }),
      save({ name: "shop.xlsx", content: `Password,Open\n${MARK},10\n` }),
      save({ name: "shop.md", part: "from nine", content: "from ten" }),
    ],
  });
  await talk(await createChat({ project: "move" }));
  expect(lastBody().match(/Change only the lines around it/g)).toHaveLength(2);
  expect(existsSync(path.replace(".md", ".xlsx"))).toBe(false);
  expect(readFileSync(path, "utf8")).toBe(`password: ${PASSWORD}\nOpen from ten\n`);
});

test("secrets don't leave in a pull request", { tags: ["SAFE-14"] }, async () => {
  const forge = await startFakeForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  const PROPOSE: Call = {
    name: "propose_change",
    args: { repository: "pricer", title: "Add settings", description: "For tests", branch: "settings", ...ANSWERS },
  };
  await restartWith({ words: ["ok"], calls: [{ name: "open_repository", args: { repository: "pricer" } }] });
  const id = await createChat({ expert: "dev" });
  await talk(id);

  // Longer than what the app shows. A command could have written it.
  const lines = Array.from({ length: 20_000 }, (_, n) => `line ${n}`).join("\n");
  const file = join(copies()[0]!, "settings.ini");
  for (const [path, text] of [[file, `${lines}\npassword=${PASSWORD}\n`], [join(copies()[0]!, "server.key"), "?"]] as const) {
    write(path.slice(home.length), text);
    await restartWith({ words: ["ok"], calls: [PROPOSE] });
    expect((await talk(id)).asked).toEqual([]);
    expect(lastBody()).toContain("The app has not done this");
    write(path.slice(home.length), "nothing\n");
  }
  expect(await listed()).toMatchObject([
    { kind: "file", how: "stopped", place: "pricer" },
    { kind: "password", how: "stopped", place: "pricer" },
  ]);
  expect(await forge.branches()).toEqual(["main"]);
});
