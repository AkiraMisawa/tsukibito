import { readFileSync, rmSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import { readTable, stateOf } from "../server/origins.ts";
import type { Keeping } from "../server/projects.ts";
import {
  correctSpreadsheet,
  readSpreadsheet,
  refillSpreadsheet,
  writeSpreadsheet,
  type Sources,
} from "../server/spreadsheets.ts";
import type { FileVersion, Origin, OriginState } from "../shared/projects.ts";
import { addGivenFolder, write } from "./folders.ts";
import { app, get, home, host, ORIGIN, post } from "./harness.ts";
import { JAPANESE_TEXT, JAPANESE_TEXT_IN_SHIFT_JIS } from "./multilingual.ts";

const NEVER = "never-answers";
/** Called whenever the app looks at a file */
const whileLooking = vi.hoisted(() => vi.fn());

vi.mock("node:fs/promises", async (load) => {
  const original = await load<typeof import("node:fs/promises")>();
  const stat = (path: string) => {
    whileLooking();
    return path.includes(NEVER) ? new Promise(() => {}) : original.stat(path);
  };
  return { ...original, stat };
});

const BOXES = "Shelf,Boxes\nWest,4\nEast,7\nNorth,2\nSouth,1\nTop,3";
const ALL = "=== Sum ===\nAll,=SUM(Data!B:B)\nLimit,20";

const none: Sources = { origins: [], read: readTable };
const results = (bytes: Uint8Array) => readSpreadsheet(bytes, false);

test("a sheet holds what its file holds", { tags: ["PROJ-38"] }, async () => {
  const given = addGivenFolder();
  const text = 'Id;Day;Later;Note\n00118;2026-12-28;11/12/2026;"=1+1"\n1,240;28-Dec-2026;12/28/2026;1-2\n';
  const { bytes, origins } = await writeSpreadsheet(`=== Data: ${given("a.csv", text)} ===`, undefined, none);
  expect(origins).toEqual([{ sheet: "Data", path: expect.any(String), modifiedAt: "2026-12-01T00:00:00.000Z" }]);
  // What could be read as something else is text, which begins with an apostrophe where there are formulas.
  expect((await readSpreadsheet(bytes, true, origins)).split("\n").slice(1)).toEqual([
    "Id,Day,Later,Note",
    "00118,2026-12-28,'11/12/2026,'=1+1",
    "1240,2026-12-28,'12/28/2026,1-2",
  ]);

  const japanese = Buffer.concat([JAPANESE_TEXT_IN_SHIFT_JIS, Buffer.from(",4")]);
  const read = await readTable(given("b.csv", japanese));
  expect(read.rows).toEqual([[JAPANESE_TEXT, "4"]]);

  const refused = [
    [given("c.csv", 'a,"b'), "isn't a table"],
    [given("d.csv", Buffer.from([0, 1, 2, 255])), "isn't a table"],
    [given("e.csv", ",".repeat(300_000)), "too large"],
    [given("f.csv", " ".repeat(30 * 1024 * 1024 + 1)), "too large"],
    [dirname(given("g.csv", "")), "isn't there now"],
    ["g.csv", "isn't there now"],
  ] as const;
  for (const [path, reason] of refused) await expect(readTable(path)).rejects.toThrow(reason);
});

test("a model names the file of a sheet, and can't write other rows under its name", { tags: ["PROJ-38"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  const data = `=== Data: ${path} ===`;
  const { bytes, notes, origins } = await writeSpreadsheet(`${ALL}\nWest,=Data!B2\n${data}`, undefined, none);
  expect(notes).toEqual([
    "The rows of Data move when its file is read again. Name whole columns, such as Data!B:B, instead:\nSum!B3 is =Data!B2",
  ]);
  const sample = "Shelf,Boxes\nWest,4\nEast,7\nNorth,2\n... 2 more rows";
  expect(await readSpreadsheet(bytes, true, origins)).toBe(`${ALL}\nWest,=Data!B2\n${data}\n${sample}`);
  expect(await readSpreadsheet(bytes, false, origins)).toContain(`All,17\nLimit,20\nWest,4\n${data}\n${BOXES}`);

  // Changing something else leaves the sheet as it was, whatever the file holds now.
  given("boxes.csv", BOXES.replace("4", "5"));
  const sources = { ...none, origins };
  const next = await correctSpreadsheet(bytes, "Limit,20\nWest,=Data!B2", "Limit,30", sources);
  expect(next).toMatchObject({ notes: [], origins });
  expect(await results(next.bytes)).toContain("All,17\nLimit,30");
  const others = await writeSpreadsheet("=== Sum ===\nAll,=SUM(Data!B:B)", next.bytes, sources);
  expect(others.origins).toEqual(origins);
  const same = await writeSpreadsheet(`${data}\n${sample}`, next.bytes, sources);
  expect(same.origins).toEqual(origins);
  expect(await results(same.bytes)).toContain("All,17");

  const refusal = "Write nothing below the heading of Data";
  await expect(correctSpreadsheet(bytes, "West,4", "West,9", sources)).rejects.toThrow(refusal);
  await expect(writeSpreadsheet(`${data}\n${BOXES}`, bytes, sources)).rejects.toThrow(refusal);
  await expect(writeSpreadsheet(`${data}\n${sample}`, undefined, none)).rejects.toThrow(refusal);
  await expect(writeSpreadsheet(data)).rejects.toThrow("can't be read here");

  // Without rows, it is read again. Without the path, the rows are the model's own.
  const again = await writeSpreadsheet(data, next.bytes, sources);
  expect(again.origins).toEqual([{ ...origins[0], modifiedAt: "2026-12-01T01:00:00.000Z" }]);
  expect(await results(again.bytes)).toContain("All,18\nLimit,30");
  const own = await writeSpreadsheet("=== Data ===\nShelf,Boxes\nWest,1", next.bytes, sources);
  expect(own.origins).toEqual([]);
  expect(await results(own.bytes)).toContain("All,1\nLimit,30");
});

test("formulas follow the rows of a file, or are named", { tags: ["PROJ-39", "PROJ-36"] }, async () => {
  const given = addGivenFolder();
  const fill = async (bytes: Uint8Array, text: string) =>
    refillSpreadsheet(bytes, [{ sheet: "Data", rows: (await readTable(given("a.csv", text))).rows }]);
  const formulas = ["=SUM(Data!B:B)", "=SUM(Data!B2:B6)", "=Data!B3", "=SUM(Data!B3:B4)", "=SUM(B1:B2)"];
  const sheet = `=== Sum ===\n${formulas.map((formula, index) => `${index},${formula}`).join("\n")}`;
  const { bytes } = await writeSpreadsheet(`${sheet}\n=== Data: ${given("a.csv", BOXES)} ===`, undefined, none);
  const valuesOf = async (bytes: Uint8Array | null) =>
    (await results(bytes!)).split("\n").slice(1, 6).map((line) => Number(line.split(",")[1]));
  expect(await valuesOf(bytes)).toEqual([17, 17, 7, 9, 34]);

  const inside = await fill(bytes, BOXES.replace("North", "New,10\nNorth"));
  expect(inside.mayMiss).toEqual([]);
  expect(await valuesOf(inside.bytes)).toEqual([27, 27, 7, 19, 54]);
  const below = await fill(bytes, `${BOXES}\nNew,10`);
  expect(below.mayMiss).toEqual(["Sum!B2"]);
  expect(await valuesOf(below.bytes)).toEqual([27, 17, 7, 9, 44]);
  const above = await fill(bytes, BOXES.replace("West", "New,10\nWest"));
  expect(above.mayMiss).toEqual(["Sum!B2"]);
  expect(await valuesOf(above.bytes)).toEqual([27, 17, 7, 9, 44]);
  const column = await fill(bytes, BOXES.replaceAll(",", ",x,"));
  expect(await valuesOf(column.bytes)).toEqual([17, 17, 7, 9, 34]);
  expect(await fill(bytes, BOXES)).toEqual({ bytes: null, mayMiss: [] });
});

/** A project with a file from somewhere else, as an expert would keep it */
async function begin(keeping: Pick<Keeping, "name" | "content" | "origins">) {
  const id: string = (await (await post("/api/projects", { name: "Move" })).json()).id;
  const { projects } = await host.agent;
  const { file } = projects.keep(id, { kind: "files", replace: false, chatId: "a", expert: "stock", ...keeping });
  // Files that are saved within a few milliseconds of each other can have the same time.
  const earlier = new Date(Date.now() - 60_000);
  utimesSync(projects.locate(id, file), earlier, earlier);
  const link = (way: string) => `/api/projects/${id}/${way}?${new URLSearchParams({ file })}`;
  return {
    ...{ id, file, projects },
    origins: () => get<OriginState[]>(link("origins")),
    versions: () => get<FileVersion[]>(link("versions")),
    read: async (...origins: Pick<Origin, "sheet" | "path">[]) => {
      const response = await post(`/api/projects/${id}/read-again`, { file, origins });
      return { status: response.status, ...(await response.json()) };
    },
    results: () => results(projects.readBytes(id, file).bytes),
  };
}

const refusal = (status: number, code: string, detail?: string) => ({ status, error: { code, detail } });

test("the user reads the file of a sheet again, or another one", { tags: ["PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  const { bytes, origins: from } = await writeSpreadsheet(`${ALL}\n=== Data: ${path} ===`, undefined, none);
  const { id, file, projects, origins, versions, read, results } = await begin({
    ...{ name: "boxes.xlsx", content: { bytes }, origins: from },
  });
  const sheet = "Data";
  const first = { sheet, path, modifiedAt: "2026-12-01T00:00:00.000Z" };
  expect(await origins()).toEqual([{ ...first, now: first.modifiedAt }]);

  // The user changes something else, and the file changes meanwhile.
  const change = async (part: string, content: string) => {
    const { updatedAt, bytes } = projects.readBytes(id, file);
    const query = new URLSearchParams({ file, updatedAt });
    const sources = { ...none, origins: projects.sheetOrigins(id, file) };
    const body = (await correctSpreadsheet(bytes, part, content, sources)).bytes as Uint8Array<ArrayBuffer>;
    const response = await app.request(`${ORIGIN}/api/projects/${id}/spreadsheet?${query}`, { method: "PUT", body });
    expect(response.status).toBe(200);
  };
  await change("Limit,20", "Limit,30");
  given("boxes.csv", `${BOXES.replace("4", "5")}\nNew,10`);
  const later = "2026-12-01T01:00:00.000Z";
  expect(await origins()).toEqual([{ ...first, now: later }]);
  expect(await read({ sheet, path })).toEqual({ status: 200, changed: true });
  expect(await results()).toContain("All,28\nLimit,30");
  const second = { ...first, modifiedAt: later };
  expect(await origins()).toEqual([{ ...second, now: later }]);
  expect(await versions()).toEqual([
    { version: 3, updatedAt: expect.any(String), origins: [second], readAgain: true },
    { version: 2, updatedAt: expect.any(String), origins: [first] },
    { version: 1, updatedAt: expect.any(String), origins: [first], chatId: "a", expert: "stock" },
  ]);

  // The same rows again are no new version, although the file is newer.
  given("boxes.csv", `${BOXES.replace("4", "5")}\nNew,10`);
  expect(await read({ sheet, path })).toEqual({ status: 200, changed: false });
  expect(await origins()).toMatchObject([{ modifiedAt: "2026-12-01T02:00:00.000Z" }]);
  expect(await versions()).toHaveLength(3);

  const other = given("next.csv", "Shelf,Boxes\nWest,1");
  expect(await read({ sheet, path: ` ${other} ` })).toEqual({ status: 200, changed: true });
  expect(await results()).toContain("All,1\nLimit,30");
  expect(await origins()).toMatchObject([{ path: other }]);

  // What is brought back comes from where it came from.
  await post(`/api/projects/${id}/restore`, { file, version: 2 });
  expect(await versions()).toMatchObject([{ version: 5, restored: 2, origins: [first] }, {}, {}, {}, {}]);
  expect(await origins()).toMatchObject([{ ...first, now: "2026-12-01T02:00:00.000Z" }]);

  const missing = join(dirname(path), "none.csv");
  expect(await read({ sheet, path: missing })).toEqual(refusal(404, "origin-missing", missing));
  const secret = given("credentials.json", "[]");
  expect(await read({ sheet, path: secret })).toEqual(refusal(400, "origin-secret", secret));
  for (const wrong of [{ path }, { sheet: "Sum", path }]) expect(await read(wrong)).toEqual(refusal(400, "bad-request"));
  expect((await read()).status).toBe(400);
  expect(await versions()).toHaveLength(5);

  // Under another name, the app wouldn't find what the formulas read.
  await post(`/api/projects/${id}/restore`, { file, version: 1 });
  const { bytes: renamed } = await writeSpreadsheet("=== Raw ===\nShelf,Boxes\nWest,4");
  projects.keep(id, { kind: "files", name: "boxes.xlsx", content: { bytes: renamed }, replace: true, origins: [first] });
  expect(await read({ sheet, path })).toEqual(refusal(400, "origin-sheet-missing", sheet));
});

test("reading a sheet again leaves the others alone and names formulas beside new rows", { tags: ["PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const path = given("boxes.csv", BOXES);
  const limits = given("limits.csv", "Shelf,Limit\nWest,9");
  const text = `=== Sum ===\nAll,=SUM(Data!B2:B6)\n=== Data: ${path} ===\n=== Limits: ${limits} ===`;
  const { bytes, origins: from } = await writeSpreadsheet(text, undefined, none);
  const { origins, read, results, versions } = await begin({ name: "boxes.xlsx", content: { bytes }, origins: from });
  given("boxes.csv", `${BOXES}\n=1+1,10`);
  given("limits.csv", "Shelf,Limit\nWest,8");
  await read({ sheet: "Data", path });
  expect(await versions()).toMatchObject([{ mayMiss: ["Sum!B1"] }, {}]);
  expect(await results()).toMatch(/Top,3\n=1\+1,10\n[^]*West,9$/);
  const [first, second] = await origins();
  expect(first).toMatchObject({ sheet: "Limits", modifiedAt: "2026-12-01T01:00:00.000Z" });
  expect(second).toMatchObject({ sheet: "Data", modifiedAt: "2026-12-01T02:00:00.000Z" });
});

test("a copy is read again until somebody writes something else into it", { tags: ["PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const path = given("notes.md", "# Four");
  const origin = { path, modifiedAt: "2026-12-01T00:00:00.000Z" };
  const { id, file, projects, origins, versions, read } = await begin({
    ...{ name: "notes.md", content: { path }, origins: [origin] },
  });
  given("notes.md", "# Five");
  expect(await read({ path: given("other.md", "# Six") })).toEqual(refusal(400, "bad-request"));
  expect(await read({ path })).toEqual({ status: 200, changed: true });
  expect(projects.read(id, file)).toBe("# Five");
  expect(await versions()).toMatchObject([{ version: 2, readAgain: true }, { version: 1, expert: "stock" }]);
  given("notes.md", "# Five");
  expect(await read({ path })).toEqual({ status: 200, changed: false });
  expect(await versions()).toHaveLength(2);

  rmSync(path);
  expect(await origins()).toEqual([{ path, modifiedAt: "2026-12-01T03:00:00.000Z", now: null }]);
  expect(await read({ path })).toEqual(refusal(404, "origin-missing", path));

  // Nobody can tell what is in a folder that doesn't answer, so nothing is said about it.
  const silent = { path: join(home, NEVER), modifiedAt: origin.modifiedAt };
  expect(await Promise.all([stateOf(silent), stateOf(silent)])).toEqual([silent, silent]);

  projects.keep(id, { kind: "files", name: "notes.md", content: { text: "# Mine" }, replace: true });
  expect(await origins()).toEqual([]);
  // What an expert has made in the folder of the app is no file of the user.
  const own = write("experts/stock/out.csv", "1");
  projects.keep(id, { kind: "files", name: "out.csv", content: { path: own }, replace: true, origins: [{ ...origin, path: own }] });
  expect(projects.versions(id, "files/out.csv")[0]).not.toHaveProperty("origins");
  expect(readFileSync(own, "utf8")).toBe("1");
});

test("nothing is lost if somebody saves the file while the app reads", { tags: ["PROJ-39"] }, async () => {
  const given = addGivenFolder();
  const path = given("notes.md", "# Four");
  const { id, file, projects, origins, read } = await begin({
    ...{ name: "notes.md", content: { text: "# Three" }, origins: [{ path, modifiedAt: "2026-11-01T00:00:00.000Z" }] },
  });
  whileLooking.mockImplementationOnce(() => {
    projects.keep(id, { kind: "files", name: "notes.md", content: { text: "# Mine" }, replace: true });
  });
  expect(await read({ path })).toEqual(refusal(409, "note-changed", file));
  expect(projects.read(id, file)).toBe("# Mine");
  expect(await origins()).toEqual([]);
});
