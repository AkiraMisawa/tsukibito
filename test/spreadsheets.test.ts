import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CellAddress,
  CellFormatChange,
  CellRange,
  NumberFormat,
  SheetEdit,
  type Sheet,
  type Workbook,
} from "@ex-grid/sheet-engine";
import { openXlsxWorkbook, saveXlsxWorkbook } from "@ex-grid/sheet-xlsx";
import { expect, test } from "vitest";
import { correctSpreadsheet, readSpreadsheet, refillSpreadsheet, writeSpreadsheet } from "../server/spreadsheets.ts";
import type { FileVersion } from "../shared/projects.ts";
import { compareWorkbooks, openWorkbook, WRITTEN } from "../shared/workbook.ts";
import { app, get, home, ORIGIN, post } from "./harness.ts";
import { xlsx } from "./xlsx.ts";

const PEARS = `Limit,5
Id,Date,Boxes,Share,Check
007,2026-12-28,4,=C3/C$5,"=IF(C3>B$1,""look"","""")"
'12,2026-12-29,6,=C4/C$5,"=IF(C4>B$1,""look"","""")"
Total,,=SUM(C3:C4)`;

const write = async (text: string, former?: Uint8Array) =>
  Buffer.from((await writeSpreadsheet(text, former)).bytes);
const read = (bytes: Uint8Array) => readSpreadsheet(bytes, true);
const open = async (bytes: Uint8Array) => (await openXlsxWorkbook(bytes, WRITTEN)).document;
const sheetOf = async (bytes: Uint8Array) => openWorkbook(await open(bytes)).sheets[0]!;
/** A spreadsheet after somebody has done more to it than a model can */
const prepared = async (text: string, prepare: (book: Workbook) => void) => {
  const book = openWorkbook(await open(await write(text)));
  prepare(book);
  return new Uint8Array(await (await saveXlsxWorkbook(book)).arrayBuffer());
};
const fontOf = (sheet: Sheet, cell: string) => sheet.getFont(CellAddress.parse(cell));
const compare = async (before: Uint8Array, after: Uint8Array) =>
  compareWorkbooks(await open(before), await open(after)).map(({ kind, place, before, after }) =>
    [kind, place, before, after].join(" | "),
  );

test("a CSV with formulas becomes an Excel file, and is read back the same", { tags: ["PROJ-36"] }, async () => {
  const { bytes, notes } = await writeSpreadsheet(PEARS);
  expect(notes).toEqual([]);
  expect(await read(bytes)).toBe(PEARS);
  expect(await readSpreadsheet(bytes, false)).toBe(
    "Limit,5,,,\nId,Date,Boxes,Share,Check\n007,2026-12-28,4,0.4,\n12,2026-12-29,6,0.6,look\nTotal,,10,,",
  );
  const sheet = await sheetOf(bytes);
  expect(["A1", "A2", "A3"].map((cell) => fontOf(sheet, cell).bold)).toEqual([false, true, false]);
  // Wide enough for the longest one, and a little more
  expect(sheet.getColumnWidth(1)).toMatchObject({ width: "12/28/2026".length + 2 });

  // What looks like something else stays what it is.
  const odd = `'=A1,'5,"a, ""b""",1E5,'tis,12.5%,"1,200",2026-12-28 09:30,09:30,TRUE,#N/A," x"`;
  const same = `'=A1,'5,"a, ""b""",1E5,'tis,0.125,1200,2026-12-28 09:30:00,09:30:00,TRUE,#N/A," x"`;
  expect(await read(await write(odd))).toBe(same);
  expect(await read(await write(same))).toBe(same);
  expect(await read(await write("=TODAY()"))).toBe("=TODAY()");
});

test("the model hears which formulas don't work", { tags: ["PROJ-36"] }, async () => {
  const { notes } = await writeSpreadsheet("0,=1/A1,=B1+1,=NOBODY(1)");
  expect(notes).toEqual(["Sheet1!B1 is #DIV/0!\nSheet1!C1 is #DIV/0!\nSheet1!D1 is #NAME?"]);
  const unreadable = Array(7).fill("=SUM(").join("\n");
  await expect(write(unreadable)).rejects.toThrow(/^Sheet1!A1: The Formula '=SUM\('[^]*\nand 2 more$/);
});

test("a change leaves the rest of a spreadsheet as it is", { tags: ["PROJ-36", "PROJ-37"] }, async () => {
  const italic = new CellFormatChange({ italic: true });
  const old = await prepared(PEARS, (book) => {
    book.do("Sheet1", SheetEdit.setCellFormat([CellRange.parse("A5:E5")], italic));
  });

  // The model puts a row into the middle and sends nothing else.
  const { bytes, notes } = await correctSpreadsheet(old, "'12,", "008,2027-01-04,1\n'12,");
  expect(await read(bytes)).toBe(`Limit,5
Id,Date,Boxes,Share,Check
007,2026-12-28,4,=C3/C$6,"=IF(C3>B$1,""look"","""")"
008,2027-01-04,1
'12,2026-12-29,6,=C5/C$6,"=IF(C5>B$1,""look"","""")"
Total,,=SUM(C3:C5)`);
  expect(notes).toEqual([
    "Formulas around it have followed:\n" +
      ["D3 is =C3/C$6", "D5 is =C5/C$6", 'E5 is =IF(C5>B$1,"look","")', "C6 is =SUM(C3:C5)"]
        .map((formula) => `Sheet1!${formula}`)
        .join("\n"),
  ]);
  const longer = await sheetOf(bytes);
  expect(["A4", "A5", "A6"].map((cell) => fontOf(longer, cell).italic)).toEqual([false, false, true]);
  expect(longer.getDisplay(CellAddress.parse("B4")).text).toBe("1/4/2027");
  expect(await compare(old, bytes)).toEqual(["row | 4 |  | 008, 2027-01-04, 1"]);

  // What it writes as a whole counts as it is.
  const changed = `Limit,3
Id,Date,Boxes,New,Share,Check
006,2026-12-27,1,x,=C3/C$5,"=IF(C3>B$1,""look"","""")"
007,2027-01-01,4,y,=C4/C$5,"=IF(C4>B$1,""look"","""")"
Total,,=SUM(C3:C4)`;
  const other = await write(changed, old);
  expect(await read(other)).toBe(changed);
  expect(await compare(old, other)).toEqual([
    "column | D |  | New, x, y",
    "row | 3 |  | 006, 2026-12-27, 1, x, =C3/C$5, =IF(C3>B$1,\"look\",\"\")",
    `row | 4 | '12, 2026-12-29, 6, =C4/C$5, =IF(C4>B$1,"look","") | `,
    "cell | B1 | 5 | 3",
    "cell | B4 | 2026-12-28 | 2027-01-01",
    // It had followed what was left of its rows.
    "cell | C5 | =SUM(C4:C4) | =SUM(C3:C4)",
  ]);
  // A new row below the header doesn't look like the header.
  const wider = await sheetOf(other);
  expect(["A2", "A3"].map((cell) => fontOf(wider, cell).bold)).toEqual([true, false]);
});

test("a part of a spreadsheet is replaced in every form", { tags: ["PROJ-34", "PROJ-36"] }, async () => {
  const old = await write(PEARS);
  const correct = async (part: string, content: string) => {
    const text = await read((await correctSpreadsheet(old, part, content)).bytes);
    return text.split("\n").slice(2);
  };
  const [first, second, total] = PEARS.split("\n").slice(2) as [string, string, string];
  const up = (line: string) => line.replaceAll("4", "3").replaceAll("C$5", "C$4");
  // A row goes, with the end of its line or with the one before.
  expect(await correct(`${first}\n`, "")).toEqual([up(second), "Total,,=SUM(C3:C3)"]);
  expect(await correct(`\n${second}`, "")).toEqual([up(first).replace(",3,", ",4,"), "Total,,=SUM(C3:C3)"]);
  // A new last row, and one that begins like what stands below it
  expect(await correct(total, `${total}\nHalf,,=C5/2`)).toEqual([first, second, total, "Half,,=C5/2"]);
  expect(await correct("Total,,=SUM(C3:C4)", "009,,2\nTotal,,=SUM(C3:C5)")).toEqual([
    first.replace("C$5", "C$6"),
    second.replace("C$5", "C$6"),
    "009,,2",
    "Total,,=SUM(C3:C5)",
  ]);
  // Nobody has said what becomes of the sum. As in Excel, it doesn't include a row below its last one.
  const { notes } = await correctSpreadsheet(old, "Total,,", "009,,2\nTotal,,");
  expect(notes).toEqual([
    "Formulas around it have followed:\nSheet1!D3 is =C3/C$6\nSheet1!D4 is =C4/C$6",
    "These begin or end beside a new row. Do they miss it?\nSheet1!C6 is =SUM(C3:C4)",
  ]);
  // Only a value, or a formula
  expect(await correct("2026-12-29,6", "2026-12-29,7")).toEqual([first, second.replace(",6,", ",7,"), total]);
  expect(await correct("SUM", "MAX")).toEqual([first, second, "Total,,=MAX(C3:C4)"]);
  expect(await correct("/C$5,\"=IF(C4", "+1,\"=IF(C4")).toEqual([first, second.replace("/C$5", "+1"), total]);
  expect(await correct("SUM(C3:C4)", "")).toEqual([first, second, "Total,,="]);
  await expect(correct("C$5", "C$6")).rejects.toThrow("more than once");
  await expect(correct("Pears", "Figs")).rejects.toThrow("not in the file");
});

test("a formula says how its result is shown", { tags: ["PROJ-36"] }, async () => {
  // The sum looks like what it adds up, as in Excel, so nobody has to say it.
  const written = 'Shelf,Boxes,Of\nWest,"1,284",1400\nEast,"5,000",=B3*2 {0}\nAll,=SUM(B2:B3),"=B4/9000 {#,##0.0%}"';
  const text = written.replace('"1,284"', "1284").replace('"5,000"', "5000");
  const old = await write(written);
  expect(await read(old)).toBe(text);
  const shown = async (bytes: Uint8Array) => {
    const sheet = await sheetOf(bytes);
    return ["C3", "B4", "C4"].map((cell) => sheet.getDisplay(CellAddress.parse(cell)).text);
  };
  expect(await shown(old)).toEqual(["10000", "6,284", "69.8%"]);

  // Whoever leaves it out changes nothing.
  const same = await write(text.replace(" {0}", ""), old);
  expect(await read(same)).toBe(text);
  const { bytes } = await correctSpreadsheet(old, "{#,##0.0%}", "{0%}");
  expect(await shown(bytes)).toEqual(["10000", "6,284", "70%"]);
  await expect(write("4,=A1 {0.0[}")).rejects.toThrow("Sheet1!B1: The number format '0.0[' is not supported");
});

test("a cell takes the look of what is written into it", { tags: ["PROJ-36"] }, async () => {
  const shown = async (bytes: Uint8Array) => {
    const sheet = await sheetOf(bytes);
    return ["B1", "B2", "B3"].map((cell) => sheet.getDisplay(CellAddress.parse(cell)).text);
  };
  const old = await write("Pears,4\nFigs,2026-12-28\nPlums,5%");
  expect(await shown(old)).toEqual(["4", "12/28/2026", "5%"]);
  expect(await shown(await write("Pears,40%\nFigs,5\nPlums,0.06", old))).toEqual(["40%", "5", "6%"]);
});

test("what the app can't calculate or change stays", { tags: ["PROJ-35", "PROJ-36", "PROJ-37"] }, async () => {
  const cells = "<c><v>2</v></c><c><f>[1]Prices!A1*A1</f><v>7</v></c><c><f>B1+1</f><v>8</v></c>";
  const linked = xlsx(`<row>${cells}</row><row><c><v>5</v></c></row>`);
  expect(await read(linked)).toBe("2,=[1]Prices!A1*A1,=B1+1\n5");
  const { bytes, notes } = await correctSpreadsheet(linked, "2,", "3,");
  expect(notes).toEqual([
    "The app can't calculate these. They keep their last result:\nSheet1!B1 is =[1]Prices!A1*A1",
  ]);
  expect(await read(bytes)).toBe("3,7,=B1+1\n5");
  const own = await correctSpreadsheet(linked, "=[1]Prices!A1*A1", "4");
  expect(await readSpreadsheet(own.bytes, false)).toBe("2,4,5\n5,,");

  const thai = "[$-1010409]0";
  const odd = await prepared("4,=A1", (book) => {
    book.do("Sheet1", SheetEdit.setNumberFormatOf([CellAddress.parse("B1")], NumberFormat.unread(thai)));
  });
  expect(await read(odd)).toBe("4,=A1");
  const next = await correctSpreadsheet(odd, "4", "5");
  expect(next.notes).toEqual([]);
  expect((await sheetOf(next.bytes)).getNumberFormat(CellAddress.parse("B1")).code).toBe(thai);

  const locked = await prepared(PEARS, (book) => book.protect("Sheet1"));
  await expect(correctSpreadsheet(locked, "Total", "New\nTotal")).rejects.toThrow("Sheet1 is protected");
  await expect(correctSpreadsheet(locked, "5\n", "6\n")).rejects.toThrow("Sheet1 is protected");
  expect(await compare(locked, await write(PEARS.replace("5", "6")))).toEqual(["cell | B1 | 5 | 6"]);
  // The file of a sheet still gets into it, and the protection stays.
  const filled = await refillSpreadsheet(locked, [{ sheet: "Sheet1", rows: [["Limit", "6"]] }]);
  expect(await read(filled.bytes!)).toBe("Limit,6");
  expect((await sheetOf(filled.bytes!)).isProtected).toBe(true);
});

test("a file with several sheets is read and written with their names", { tags: ["PROJ-36"] }, async () => {
  const text = "=== Data ===\nPears,4\nFigs,5\n=== All it's ===\nSum,=SUM(Data!B1:B2)\nFigs,=Data!B2";
  const old = await write(text);
  expect(await read(old)).toBe(text);
  const { bytes } = await correctSpreadsheet(old, "Figs,5", "Plums,1\nFigs,5");
  expect(await read(bytes)).toBe(text.replace("Figs,5", "Plums,1\nFigs,5").replaceAll("B2", "B3"));

  // Sheets that aren't named stay, and formulas in them follow, too.
  const more = await write("=== Data ===\nPlums,1\nPears,4\nFigs,5\n=== New ===\n='All it''s'!B1", old);
  expect(await read(more)).toBe(
    "=== Data ===\nPlums,1\nPears,4\nFigs,5\n=== All it's ===\nSum,=SUM(Data!B2:B3)\nFigs,=Data!B3\n=== New ===\n='All it''s'!B1",
  );
  expect(await compare(old, more)).toEqual(["row | 1 |  | Plums, 1", "sheet |  |  | "]);
  expect(await compare(more, old)).toEqual(["row | 1 | Plums, 1 | ", "sheet |  |  | "]);
  await expect(write("Pears,4", old)).rejects.toThrow("above each sheet. There is Data, All it's");
  await expect(write('Pears,"4')).rejects.toThrow('double those in it: "4');
});

test("what the user changes is one version, and overwrites nothing", { tags: ["PROJ-35"] }, async () => {
  const project = (await (await post("/api/projects", { name: "Move" })).json()).id;
  const folder = join(home, "projects", project, "files");
  mkdirSync(folder, { recursive: true });
  const file = "files/pears.xlsx";
  writeFileSync(join(folder, "pears.xlsx"), await write("1"));
  const link = (way: string, query: object) =>
    `${ORIGIN}/api/projects/${project}/${way}?${new URLSearchParams({ file, ...query })}`;
  const save = async (text: string, updatedAt: string, more = {}) =>
    app.request(link("spreadsheet", { updatedAt, ...more }), { method: "PUT", body: await write(text) });
  /** The version and the time of what was saved */
  const saved = async (response: Promise<Response>) => (await (await response).json()) as FileVersion;
  const copy = (version = {}) => app.request(link("copy", version));
  const versions = async () => {
    const all = await get<FileVersion[]>(`/api/projects/${project}/versions?file=${file}`);
    const text = async ({ version }: FileVersion) =>
      read(new Uint8Array(await (await copy({ version })).arrayBuffer()));
    return Promise.all(all.map(text));
  };
  const first = JSON.parse((await copy()).headers.get("etag")!);

  // The first change is a new version, and the next ones go on with it.
  const second = await saved(save("2", first));
  expect(second.version).toBe(2);
  const third = await saved(save("3", second.updatedAt, { goesOn: true }));
  expect(third.version).toBe(2);
  expect(JSON.parse((await copy()).headers.get("etag")!)).toBe(third.updatedAt);
  expect(await versions()).toEqual(["3", "1"]);

  // Somebody who has what was there before learns that it isn't there any more.
  for (const late of [await save("4", first), await save("4", second.updatedAt)]) {
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: { code: "note-changed", detail: file } });
  }
  expect(await versions()).toEqual(["3", "1"]);

  // What was brought back is not a part of the work before.
  await post(`/api/projects/${project}/restore`, { file, version: 1 });
  const again = JSON.parse((await copy()).headers.get("etag")!);
  const last = await saved(save("5", again, { goesOn: true }));
  expect(last.version).toBe(4);
  expect(await versions()).toEqual(["5", "1", "3", "1"]);

  expect((await save("6", first, { file: "files/none.xlsx" })).status).toBe(409);
  for (const file of ["memory/note.xlsx", "files/pears.csv", "files/../pears.xlsx"]) {
    expect((await save("6", last.updatedAt, { file })).status).toBe(400);
  }
});
