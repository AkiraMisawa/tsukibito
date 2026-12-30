import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { expect, test, vi } from "vitest";
import { CopyWatch } from "../server/copyWatch.ts";
import type { Activity, ChangedCopy, ChangedText, ChatState, Compared } from "../shared/chat.ts";
import type { Call } from "./fake-azure.ts";
import { copies, startFakeForge } from "./fake-forge.ts";
import { JAPANESE_TEXT, JAPANESE_TEXT_IN_SHIFT_JIS } from "./multilingual.ts";
import { app, azure, createChat, FIRST, get, ORIGIN, post, restartWith, SHELL_TOOL, watchUntil } from "./harness.ts";
import { addDeveloper, propose, publish, say, verifyChange } from "./published.ts";

const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };

/** A file in the copy of the first request */
const copy = (...path: string[]) => join(copies()[0]!, ...path);

/** An expert with a copy of these files that nothing has changed yet */
async function openCopy(files?: Record<string, string>): Promise<string> {
  const forge = await startFakeForge({ files });
  addDeveloper(forge);
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  return id;
}

/** What someone who looks at the conversation sees as soon as it is so */
const seen = async (id: string, isSo: (changes: ChangedCopy[]) => boolean) =>
  (await watchUntil(id, ({ changes }) => changes !== null && isSo(changes))).changes!;

const textsOf = (id: string, { before, after }: ChangedText) => {
  const hashes = Object.entries({ before, after }).flatMap(([name, hash]) => (hash ? `${name}=${hash}` : []));
  return get<Compared | null>(`/api/chats/${id}/changes/pricer?${hashes.join("&")}`);
};

test("whoever looks sees what an expert has changed, without a model", { tags: ["DEV-31", "DEV-37"] }, async () => {
  const id = await openCopy({ "price.txt": "one\ntwo\nthree\n", "old.txt": "old\n", "same.txt": "same\n" });
  // Nobody looks until all of it is there.
  await restartWith({ words: [] });
  const asked = azure.requests.length;
  writeFileSync(copy("price.txt"), "one\n2\nthree\nfour\n");
  rmSync(copy("old.txt"));
  mkdirSync(copy("data"));
  writeFileSync(copy("data", "names.csv"), JAPANESE_TEXT_IN_SHIFT_JIS);
  writeFileSync(copy("data", "raw.bin"), Buffer.from([0, 1, 2, 255]));
  const [change, ...others] = await seen(id, (changes) => changes.length > 0);
  expect(others).toEqual([]);
  expect(change).toMatchObject({
    repository: "pricer",
    files: [
      { path: "data/names.csv", removed: 0, count: 1, state: "added", texts: { before: null } },
      { path: "data/raw.bin", added: 0, removed: 0, count: 0, state: "added", texts: null },
      { path: "old.txt", added: 0, removed: 1, count: 1, state: "deleted", texts: { after: null } },
      { path: "price.txt", added: 2, removed: 1, count: 2, state: "changed" },
    ],
  });
  const [names, , old, price] = change!.files.map(({ texts }) => texts!);
  expect(await textsOf(id, price!)).toEqual({
    before: "one\ntwo\nthree\n",
    after: "one\n2\nthree\nfour\n",
    // The texts have the rest.
    hunks: "@@ -1,3 +1,4 @@\n \n-\n+\n \n+\n",
  });
  expect(await textsOf(id, old!)).toEqual({ before: "old\n", after: null, hunks: null });
  expect(await textsOf(id, names!)).toEqual({ before: null, after: JAPANESE_TEXT, hunks: null });

  // One that would keep the screen busy isn't shown.
  writeFileSync(copy("long.txt"), "0123456789\n".repeat(100_000));
  const long = await seen(id, ([change]) => change!.files.some(({ path }) => path === "long.txt"));
  const { texts, added } = long[0]!.files.find(({ path }) => path === "long.txt")!;
  expect(added).toBe(100_000);
  expect(await textsOf(id, texts!)).toBeNull();

  const status = async (path: string) => (await app.request(`${ORIGIN}/api/chats/${id}/changes/${path}`)).status;
  expect(await status("pricer?before=HEAD")).toBe(400);
  expect(await status(`other?before=${price!.before}`)).toBe(404);
  expect(azure.requests.length).toBe(asked);
});

test("it stays up to date while the expert works, and names the file being written", { tags: ["DEV-32"] }, async () => {
  const id = await openCopy();
  const isDone = Promise.withResolvers<void>();
  await restartWith({
    words: ["Now ", "done"],
    until: isDone.promise,
    calls: [
      { name: "view", args: { path: copy("price.txt") } },
      { name: "edit", args: { path: copy("price.txt"), old_str: "two", new_str: "2" } },
      { name: "create", args: { path: copy("new.txt"), file_text: "new\n" } },
      { name: "open_repository", args: { repository: "pricer" } },
    ],
  });
  const does: Activity[] = [];
  const paths = ({ changes }: ChatState) => (changes ?? []).flatMap(({ files }) => files.map(({ path }) => path));
  const files = (tool: string) => new Set(does.filter((each) => each.tool === tool).map(({ file }) => file));
  const isWatched = Promise.withResolvers<void>();
  const changed = watchUntil(id, (state) => {
    isWatched.resolve();
    if (state.activity) does.push(state.activity);
    // Both files can be there before the last call begins.
    return paths(state).length === 2 && files("open_repository").size > 0;
  });
  await isWatched.promise;
  await post(`/api/chats/${id}/messages`, { text: "Go", model: FIRST });
  const { running } = await changed;
  // It didn't wait for the end of the reply.
  expect(running).toBe(true);
  isDone.resolve();
  // Claude Code gives a new file another name while it writes it, and that can be seen for a moment.
  await watchUntil(id, (state) => !state.running && isDeepStrictEqual(paths(state), ["new.txt", "price.txt"]));
  expect([...files("edit")]).toEqual([copy("price.txt")]);
  expect([...files("create")]).toEqual([copy("new.txt")]);
  expect([...files("open_repository")]).toEqual([undefined]);
});

test("what a command changes is shown, too", { tags: ["DEV-32"] }, async () => {
  const id = await openCopy();
  const command = `echo x > "${copy("made.txt")}"`;
  await restartWith({
    words: ["ok"],
    calls: [{ name: SHELL_TOOL, args: { command, description: "x", dangerouslyDisableSandbox: true } }],
  });
  await say(id);
  const [change] = await seen(id, (changes) => changes.length > 0);
  expect(change!.files).toMatchObject([{ path: "made.txt", state: "added" }]);
});

test("a conflict is shown with its marks, and nothing is left once a change is published", { tags: ["DEV-18", "DEV-31"] }, async () => {
  const errors = vi.spyOn(console, "error");
  const forge = await startFakeForge();
  const id = await publish(forge);
  await seen(id, (changes) => changes.length === 0);
  await forge.commit({ "price.txt": "one\ntwo\n3\n", "other.txt": "new\n" });
  await restartWith({ words: ["ok"], calls: [{ name: "update_copy", args: { repository: "pricer" } }] });
  await say(id);
  const [conflict] = await seen(id, (changes) => changes.length > 0);
  // What others have changed isn't part of it.
  expect(conflict!.files.map(({ path }) => path)).toEqual(["price.txt"]);
  expect((await textsOf(id, conflict!.files[0]!.texts!))!.after).toMatch(/^<<<<<<< .+\n1\n=======\n/);

  writeFileSync(copy("price.txt"), "1\n3\n");
  await restartWith({ words: ["ok"], calls: [propose({ title: "Take in main", description: "Both", branch: "round" })] });
  await verifyChange(id);
  await say(id);
  await seen(id, (changes) => changes.length === 0);
  // Nothing that is compared goes away meanwhile.
  expect(errors.mock.calls).toEqual([]);
});

test("copies aren't deleted while Git reads them", { tags: ["DEV-9", "DEV-32"] }, async () => {
  const steps: string[] = [];
  const comparisons: (() => void)[] = [];
  const watch = new CopyWatch(
    () => new Promise((resolve) => comparisons.push(() => resolve([]))),
    () => steps.push("shown"),
  );
  watch.look("chat");
  // Something has changed since that began.
  watch.look("chat");
  const forgotten = watch.forget("chat").then(() => steps.push("deleted"));
  comparisons[0]!();
  await forgotten;
  expect(steps).toEqual(["shown", "deleted"]);
  expect(comparisons).toHaveLength(1);
});
