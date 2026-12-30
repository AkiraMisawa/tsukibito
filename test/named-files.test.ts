import { existsSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { canBeFile, type FileBeside, type NamedFiles } from "../shared/namedFiles.ts";
import type { SentFile } from "../shared/projects.ts";
import { copy, lines, OPEN } from "./changed-copy.ts";
import { startFakeForge } from "./fake-forge.ts";
import { addExpert, addGivenFolder, write } from "./folders.ts";
import { app, createChat, FIRST, get, home, host, ORIGIN, post, restartWith, settle } from "./harness.ts";
import { addDeveloper, say } from "./published.ts";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const find = async (chat: string, names: string[]): Promise<NamedFiles> =>
  (await post(`/api/chats/${chat}/named-files`, { names })).json();
const pathOf = (chat: string, name: string, more = "") =>
  `/api/chats/${chat}/named-file${more}?${new URLSearchParams({ name })}`;
const send = async (chat: string, text: string, files: Record<string, string | Buffer> = {}) => {
  const encoded = Object.entries(files).map(([name, content]) => ({ name, data: Buffer.from(content).toString("base64") }));
  expect((await post(`/api/chats/${chat}/messages`, { text, model: FIRST, files: encoded })).status).toBe(202);
  await settle();
};

test("the app finds the files of a project that a conversation names", { tags: ["SCREEN-29"] }, async () => {
  const given = addGivenFolder();
  const boxes = given("boxes.csv", "Shelf,Boxes\nWest,4");
  await restartWith({ words: ["ok"] });
  const pears = addGivenFolder()("pears.csv", "Pears\n12");
  const project = { name: "Move the stock", folders: [join(boxes, ".."), pears] };
  const { id } = await (await post("/api/projects", project)).json();
  const { projects } = await host.agent;
  const keep = (name: string, kind: "files" | "memory" = "files") =>
    projects.keep(id, { kind, name, content: { text: "Four boxes" }, replace: false });
  keep("report.md");
  keep("limits.md", "memory");
  keep("both.md");
  keep("both.md", "memory");
  const chat = await createChat({ project: id });
  await send(chat, "Look at this", { "count.csv": "Pears\n12", ".env": "KEY=1" });
  const [sent] = await get<SentFile[]>(`/api/projects/${id}/attached`);
  const { directory } = projects.get(id);
  const report = { kind: "project", project: id, file: "files/report.md" };

  const names = {
    "files/report.md": report,
    "./files/report.md": report,
    "files\\report.md": report,
    "report.md": report,
    [join(directory, "files", "report.md")]: report,
    [pathToFileURL(join(directory, "files", "report.md")).href]: report,
    "memory/limits.md": { ...report, file: "memory/limits.md" },
    "count.csv": { ...report, file: sent!.file },
    [sent!.file]: { ...report, file: sent!.file },
    // Other conversations don't get it.
    ".env": { kind: "beside" },
    "boxes.csv": { kind: "given", project: id, path: boxes },
    [`${basename(dirname(boxes))}/boxes.csv`]: { kind: "given", project: id, path: boxes },
    "pears.csv": { kind: "given", project: id, path: pears },
    [boxes]: { kind: "given", project: id, path: boxes },
    [join(boxes, "..")]: { kind: "given", project: id, path: join(boxes, "..") },
  };
  const others = [
    // Nobody knows which one is meant.
    "both.md",
    "gone.md",
    "files/../PROJECT.md",
    join(directory, "PROJECT.md"),
    join(home, "config.json"),
    `../${home.split(/[\\/]/).at(-1)}`,
    "file://elsewhere/files/report.md",
    "https://wiki.invalid/report.md",
    "count()",
  ];
  expect(await find(chat, [...Object.keys(names), ...others])).toEqual(names);
  const other = await createChat({ project: id });
  expect(await find(other, [".env", "count.csv", sent!.file])).toEqual({ [sent!.file]: { ...report, file: sent!.file } });
});

test("a file without another place in the app is read for its conversation only", { tags: ["SCREEN-29"] }, async () => {
  const given = addGivenFolder();
  const boxes = given("boxes.csv", "Shelf,Boxes\nWest,4");
  addExpert("stock", "Stock", "folders: [results]\n");
  await restartWith({ words: ["ok"] }, { experts: { stock: { folders: { results: join(boxes, "..") } } } });
  const chat = await createChat({ expert: "stock" });
  await send(chat, "Look at this", { "count.csv": "Pears\n12", "shelf.png": PNG });

  const note = { kind: "note", expert: "stock", file: "knowledge/facts.md" };
  const beside = { kind: "beside" };
  const facts = join(home, "experts", "stock", "knowledge", "facts.md");
  expect(existsSync(facts)).toBe(true);
  const names = {
    "knowledge/facts.md": note,
    [facts]: note,
    "skills/count/SKILL.md": { ...note, file: "skills/count/SKILL.md" },
    "count.csv": beside,
    "shelf.png": beside,
    "boxes.csv": beside,
    [boxes]: beside,
  };
  const others = ["knowledge/gone.md", "EXPERT.md", join(boxes, ".."), join(boxes, "..", "..", "x.csv")];
  expect(await find(chat, [...Object.keys(names), ...others])).toEqual(names);

  const shown = await get<FileBeside>(pathOf(chat, boxes));
  expect(shown).toMatchObject({ name: "boxes.csv", text: "Shelf,Boxes\nWest,4", cut: false, isImage: false, size: 18 });
  expect(await get(pathOf(chat, "count.csv"))).toMatchObject({ name: "count.csv", text: "Pears\n12" });
  expect(await get(pathOf(chat, "shelf.png"))).toMatchObject({ text: null, isImage: true });
  const copies = await Promise.all(
    ["count.csv", "shelf.png"].map((name) => app.request(ORIGIN + pathOf(chat, name, "/copy"))),
  );
  expect(copies.map(({ headers }) => headers.get("content-type"))).toEqual(["application/octet-stream", "image/png"]);
  expect(Buffer.from(await copies[1]!.arrayBuffer()).equals(PNG)).toBe(true);

  const other = await createChat({});
  expect(await find(other, Object.keys(names))).toEqual({});
  for (const name of ["count.csv", boxes, facts]) {
    expect((await app.request(ORIGIN + pathOf(other, name))).status).toBe(404);
  }
});

test("only what can be the name of a file is looked for", { tags: ["SCREEN-29"] }, () => {
  const files = ["report.md", "a/b", "C:\\stock\\boxes.csv", "file:///tmp/a.md", "Report of June.md", "~/results/"];
  const others = ["", "count()", "https://wiki.invalid/a.md", "mailto:a@wiki.invalid", "#project/a", "a.md\nb.md", `${"a".repeat(500)}.md`];
  expect(files.filter(canBeFile)).toEqual(files);
  expect(others.filter(canBeFile)).toEqual([]);
});

test("the app finds the code that a conversation names, and nothing beside it", { tags: ["DEV-43"] }, async () => {
  addDeveloper(await startFakeForge({ files: { "src/price.py": lines(60), "docs/readme.md": "# Prices\n", "main.py": "1\n" } }));
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  const beside = { kind: "beside" };
  const names = [
    "src/price.py",
    "./src/price.py",
    "pricer/src/price.py",
    copy("src", "price.py"),
    "src/price.py:42",
    "src/price.py:42-50",
    "src/price.py:42:7",
    "src/price.py#L42-L50",
    "docs/readme.md:1",
    "main.py:1",
    "pricer/main.py:1-2",
  ];
  const secret = write("secret.txt", "KEY=1");
  // Windows lets only administrators make links to files.
  if (process.platform !== "win32") symlinkSync(join(home, "config.json"), copy("link.json"));
  symlinkSync(home, copy("folder"), "junction");
  symlinkSync(copy(".git"), copy("kept"), "junction");
  const others = [
    "price.py",
    "src",
    "src/gone.py:42",
    "gone.py:42",
    ".git/config",
    "src/../.git/config",
    copy(".GIT", "config"),
    "link.json",
    "folder/secret.txt",
    "kept/config",
    "../../secret.txt",
    secret,
  ];
  expect(await find(id, [...names, ...others])).toEqual(Object.fromEntries(names.map((name) => [name, beside])));

  const read = (chat: string, name: string) => get<FileBeside>(pathOf(chat, name));
  const code = { name: "price.py", inCopy: "pricer/src/price.py", text: lines(60) };
  expect(await read(id, "src/price.py")).toMatchObject(code);
  expect(await read(id, "src/price.py:42")).toMatchObject({ ...code, lines: [42, 42] });
  expect(await read(id, "src/price.py:42:7")).toMatchObject({ ...code, lines: [42, 42] });
  expect(await read(id, "src/price.py#L42-L50")).toMatchObject({ ...code, lines: [42, 50] });

  // Whoever has asked for it speaks of the same files.
  const asker = await createChat({});
  expect(await find(asker, names)).toEqual({});
  const { requests } = await host.agent;
  requests.set(id, { ...requests.get(id)!, askedBy: { chatId: asker, callId: "1" } });
  expect(await read(asker, "src/price.py:42-50")).toMatchObject({ ...code, lines: [42, 50] });
});
