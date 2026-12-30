import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { Outside } from "../server/outside.ts";
import type {
  AddedFile,
  FileVersion,
  GivenView,
  Outside as Seen,
  ProjectDraft,
  ProjectFile,
  ProjectRoom,
} from "../shared/projects.ts";
import { addGivenFolder, silenceFolders } from "./folders.ts";
import { app, get, home, host, ORIGIN, post } from "./harness.ts";

const BOXES = "Shelf,Boxes\nWest,4";
const MORE = "Shelf,Boxes\nWest,5";

/** A project, and what the user can do with its files */
async function begin(draft: Partial<ProjectDraft> = {}) {
  const { id } = await (await post("/api/projects", { name: "Move the stock", ...draft })).json();
  const path = `/api/projects/${id}`;
  const { projects } = await host.agent;
  const answer = async (response: Response | Promise<Response>) => {
    const { ok, status } = await response;
    const text = await (await response).text();
    return ok ? (text ? JSON.parse(text) : null) : { status, ...JSON.parse(text) };
  };
  return {
    id,
    projects,
    /** Sends the content of a file, as a browser does. */
    put: (name: string, content: string, headers = {}): Promise<AddedFile> =>
      answer(app.request(`${ORIGIN}${path}/files?${new URLSearchParams({ name })}`, { method: "PUT", body: content, headers })),
    copy: (from: object) => answer(post(`${path}/files`, from)),
    takeBack: (file: string, version: number) => answer(post(`${path}/take-back`, { file, version })),
    files: async () => (await get<ProjectFile[]>(`${path}/files`)).map(({ file }) => file).toSorted(),
    versions: (file: string) => get<FileVersion[]>(`${path}/versions?${new URLSearchParams({ file })}`),
    outside: () => get<Seen>(`${path}/outside`),
    open: (place: string): Promise<GivenView & { status?: number }> =>
      answer(app.request(`${ORIGIN}${path}/given?${new URLSearchParams({ path: place })}`)),
  };
}

const refusal = (status: number, code: string, detail: string) => ({ status, error: { code, detail } });

test("the same content is kept once, and another one under a known name is a new version", { tags: ["PROJ-46", "PROJ-47"] }, async () => {
  const { projects, id, put, takeBack, files, versions } = await begin();
  const file = "files/boxes.csv";
  expect(await put("boxes.csv", BOXES)).toEqual({ file, version: 1, isNew: true });
  expect(await put("again.csv", BOXES)).toEqual({ file, version: 1, isNew: false });
  const [first] = await versions(file);
  // Windows and a Mac know only one file of this name.
  expect(await put("Boxes.csv", MORE)).toEqual({ file, version: 2, isNew: true });
  expect(await files()).toEqual([file]);

  // Whoever takes it back has the version before, as if nothing had happened.
  await takeBack(file, 2);
  expect(projects.read(id, file)).toBe(BOXES);
  expect(await versions(file)).toEqual([first]);
  await put("boxes.csv", MORE);
  expect(await versions(file)).toMatchObject([{ version: 2 }, first]);
  await takeBack(file, 2);
  projects.keep(id, { kind: "files", name: "boxes.csv", content: { text: "Ours" }, replace: true, expert: "stock" });
  expect(await takeBack(file, 1)).toEqual(refusal(409, "note-changed", file));
  expect(projects.read(id, file)).toBe("Ours");

  await put("other.csv", MORE);
  await takeBack("files/other.csv", 1);
  expect(await files()).toEqual([file]);
});

test("the user deletes what files held before", { tags: ["PROJ-23", "PROJ-53"] }, async () => {
  const { id, projects, put, takeBack, versions } = await begin();
  const file = "files/boxes.csv";
  const room = async () => (await get<ProjectRoom>(`/api/projects/${id}/storage`)).files;
  for (const content of ["1", "22", "333"]) await put("boxes.csv", content);
  await put("pears.csv", "12345");
  const pears = { file: "files/pears.csv", now: 5, former: 0, versions: 0 };
  expect(await room()).toEqual(expect.arrayContaining([{ file, now: 3, former: 3, versions: 2 }, pears]));

  const [newest] = await versions(file);
  const clean = () => app.request(`${ORIGIN}/api/projects/${id}/versions`, { method: "DELETE", headers: { origin: ORIGIN } });
  expect((await clean()).status).toBe(204);
  expect(await room()).toEqual(expect.arrayContaining([{ file, now: 3, former: 0, versions: 0 }, pears]));
  // The numbers go on, because conversations name them.
  expect(await versions(file)).toEqual([newest]);
  expect(newest).toMatchObject({ version: 3 });
  expect(() => projects.read(id, file, 2)).toThrow("files/boxes.csv (2)");
  expect(await put("boxes.csv", "4444")).toMatchObject({ version: 4 });
  expect((await versions(file)).map(({ version }) => version)).toEqual([4, 3]);
  await takeBack(file, 4);
  expect(projects.read(id, file)).toBe("333");
  // What was there before that is gone, so nothing takes its place.
  expect(await takeBack(file, 3)).toEqual(refusal(409, "note-changed", file));
  expect(projects.read(id, file)).toBe("333");
});

test("a copy has a name that every system can have", { tags: ["PROJ-46"] }, async () => {
  const { put, files } = await begin();
  const names = ["a/b:c?.csv", " .hidden. ", "con.txt", "", `${"long".repeat(50)}.xlsx`, "cafe\u0301.txt"];
  for (const [index, name] of names.entries()) await put(name, `content ${index}`);
  expect(await files()).toEqual(
    ["a_b_c_.csv", "hidden", "_con.txt", "_", `${"long".repeat(50).slice(0, 94)}.xlsx`, "caf\u00e9.txt"]
      .map((name) => `files/${name}`)
      .toSorted(),
  );
});

test("a file is copied from its path, and then knows its original", { tags: ["PROJ-46", "PROJ-48"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  const { copy, versions, outside, projects, id } = await begin();
  const file = "files/boxes.csv";
  expect(await copy({ path })).toEqual({ file, version: 1, isNew: true });
  expect(await versions(file)).toMatchObject([{ origins: [{ path, modifiedAt: "2026-12-01T00:00:00.000Z" }] }]);
  expect(await outside()).toEqual({ given: [], changed: [] });
  given("boxes.csv", MORE);
  expect(await outside()).toEqual({ given: [], changed: [file] });
  // The copy stays as it is.
  expect(projects.read(id, file)).toBe(BOXES);
  rmSync(path);
  expect(await outside()).toEqual({ given: [], changed: [] });
});

test("secrets, folders and what is too large aren't copied", { tags: ["PROJ-46"] }, async () => {
  const given = addGivenFolder();
  const { put, copy, files } = await begin();
  const secret = given("credentials.json", "{}");
  expect(await copy({ path: secret })).toEqual(refusal(400, "origin-secret", secret));
  expect(await put("credentials.json", "{}")).toEqual(refusal(400, "origin-secret", "credentials.json"));
  for (const path of [dirname(secret), join(dirname(secret), "none.csv"), "boxes.csv"]) {
    expect(await copy({ path })).toEqual(refusal(404, "origin-missing", path));
  }
  const large = given("large.csv", "");
  const tooMuch = 100 * 1024 * 1024 + 1;
  truncateSync(large, tooMuch);
  expect(await copy({ path: large })).toEqual(refusal(413, "copy-too-large", large));
  expect(await put("large.csv", "1", { "content-length": `${tooMuch}` })).toEqual(refusal(413, "copy-too-large", "large.csv"));
  expect(await copy({ chat: "none", name: "boxes.csv" })).toEqual(refusal(404, "note-not-found", "boxes.csv"));
  expect(await files()).toEqual([]);
});

test("a folder that is used where it is shows what is in it", { tags: ["PROJ-49"] }, async () => {
  const given = addGivenFolder();
  const first = given("first.csv", BOXES);
  const folder = dirname(first);
  given("second.bin", Buffer.from([0, 1, 2, 255]));
  given(".hidden", "");
  mkdirSync(join(folder, "old"));
  writeFileSync(join(folder, "old", "notes.md"), "# Old");
  const other = addGivenFolder()("other.csv", MORE);
  const { open } = await begin({ folders: [folder, other] });

  expect(await open(folder)).toMatchObject({
    ...{ kind: "folder", path: folder, parent: null, more: 0 },
    entries: [
      { name: "old", path: join(folder, "old"), isFolder: true },
      { name: "second.bin", isFolder: false, size: 4, modifiedAt: "2026-12-01T01:00:00.000Z" },
      { name: "first.csv", isFolder: false, size: BOXES.length },
    ],
  });
  expect(await open(join(folder, "old"))).toMatchObject({ parent: folder, entries: [{ name: "notes.md" }] });
  expect(await open(join(folder, "old", "notes.md"))).toMatchObject({ kind: "file", parent: join(folder, "old"), text: "# Old" });
  expect(await open(first)).toMatchObject({ kind: "file", size: BOXES.length, text: BOXES, cut: false });
  expect(await open(join(folder, "second.bin"))).toMatchObject({ kind: "file", text: null });
  expect(await open(other)).toMatchObject({ kind: "file", parent: null, text: MORE });
  given("long.txt", "x".repeat(300_000));
  expect(await open(join(folder, "long.txt"))).toMatchObject({ text: "x".repeat(200_000), cut: true });

  for (const path of [dirname(folder), `${folder}/../${basename(dirname(other))}`, `${folder}-more`, join(folder, "none"), dirname(other), "", "old"]) {
    expect(await open(path)).toEqual(refusal(404, "origin-missing", path));
  }
});

test("of a large folder, the newest files are shown", { tags: ["PROJ-49"] }, async () => {
  const given = addGivenFolder();
  let path = "";
  for (let day = 0; day < 503; day++) path = given(`day-${String(day).padStart(3, "0")}.csv`, "");
  const { open } = await begin({ folders: [dirname(path)] });
  const view = await open(dirname(path));
  expect(view).toMatchObject({ kind: "folder", more: 3 });
  const names = view.kind === "folder" ? view.entries.map(({ name }) => name) : [];
  expect([names[0], names.at(-1), names.length]).toEqual(["day-502.csv", "day-003.csv", 500]);
});

test("the project names a folder in the home folder with ~", { tags: ["PROJ-49"] }, async () => {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  writeFileSync(join(folder, "boxes.csv"), BOXES);
  const entry = `~/${basename(folder)}`;
  const { open, outside } = await begin({ folders: [entry] });
  expect(await outside()).toEqual({ given: [{ entry, path: folder, kind: "folder" }], changed: [] });
  expect(await open(entry)).toMatchObject({ path: folder, entries: [{ name: "boxes.csv", path: join(folder, "boxes.csv") }] });
});

test("a folder that doesn't answer holds up nothing else", { tags: ["PROJ-48"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  const share = join(home, "share");
  const missing = join(home, "missing");
  mkdirSync(share);
  const { id, projects, copy } = await begin({ folders: [share, path, missing] });
  await copy({ path });
  given("boxes.csv", MORE);

  const { hush, wake, losePatience } = silenceFolders();
  const outside = new Outside();
  onTestFinished(() => outside.stop());
  hush(share);
  const look = (kind: "folder" | null) => ({
    given: [
      { entry: share, path: share, kind },
      { entry: path, path, kind: "file" },
      { entry: missing, path: missing, kind: null },
    ],
    changed: ["files/boxes.csv"],
  });
  const seen = outside.see(projects, id);
  const origin = { path, modifiedAt: "2026-12-01T00:00:00.000Z" };
  expect(await outside.stateOf(origin)).toEqual({ ...origin, now: "2026-12-01T01:00:00.000Z" });
  losePatience();
  expect(await seen).toEqual(look(null));

  // It isn't asked again for a while, so nobody waits for it.
  expect(await outside.see(projects, id)).toEqual(look(null));
  const silent = { path: share, modifiedAt: origin.modifiedAt };
  expect(await outside.stateOf(silent)).toEqual(silent);
  wake(share);
  vi.advanceTimersByTime(60_000);
  expect(await outside.see(projects, id)).toEqual(look("folder"));

  // The process that looks ends when nobody needs it, and starts again.
  const running = () => process.getActiveResourcesInfo().filter((each) => each === "ProcessWrap").length;
  const before = running();
  vi.advanceTimersByTime(120_000);
  await expect.poll(running).toBeLessThan(before);
  expect(await outside.see(projects, id)).toEqual(look("folder"));
});
