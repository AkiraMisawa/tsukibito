import { buildScene } from "@ex-grid/chart";
import { expect, test } from "vitest";
import { figuresIn, toFigure, toGraph, type FigureData } from "../shared/figures.ts";
import { defineGraph } from "../shared/graph.ts";
import { writeSpreadsheet } from "../server/spreadsheets.ts";
import { get, host, post } from "./harness.ts";

const chartOf = (address: string) => toFigure(address, "files/report.md")?.chart;

test("the address of a picture says what to draw", { tags: ["PROJ-44"] }, () => {
  expect(toFigure("gaps.csv", "files/report.md")).toEqual({ file: "files/gaps.csv" });
  expect(toFigure("../files/a%20b.xlsx?sheet=The%20sum", "memory/note.md")).toEqual({
    file: "files/a b.xlsx",
    sheet: "The sum",
  });
  expect(chartOf("gaps.csv?chart")).toBeDefined();
  expect(chartOf("gaps.csv?x=T+1&y=P+L,In%20%,A%2CB&by=%FF&bars&extremes")).toEqual({
    x: "T+1",
    y: ["P+L", "In %", "A,B"],
    by: "%FF",
    bars: true,
    points: false,
    extremes: true,
  });
  expect(chartOf("gaps.csv?y=A=B")?.y).toEqual(["A=B"]);
  for (const other of ["photo.png", "https://example.com/gaps.csv", "//example.com/gaps.csv", "report.md"]) {
    expect(toFigure(other, "files/report.md")).toBeNull();
  }
  const text = "![One](a.csv) and ![](<b c.xlsx?y=A B>)\n[no picture](c.csv) ![Photo](d.png)";
  expect(figuresIn(text, "files/report.md").map(({ file, chart }) => [file, chart?.y])).toEqual([
    ["files/a.csv", undefined],
    ["files/b c.xlsx", ["A B"]],
  ]);
});

test("a figure has what the file held at the time", { tags: ["PROJ-44"] }, async () => {
  const { id } = await (await post("/api/projects", { name: "Move the stock" })).json();
  const { projects } = await host.agent;
  const keep = (name: string, content: { text: string } | { bytes: Uint8Array }) =>
    projects.keep(id, { kind: "files", name, content, replace: true });
  const read = (address: string, at?: string) =>
    get<FigureData>(`/api/projects/${id}/figure?${new URLSearchParams({ from: "files/report.md", address, ...(at && { at }) })}`);

  keep("gaps.csv", { text: "Desk,Gap\n\nRates,4\n" });
  const { rows, updatedAt } = await read("gaps.csv");
  expect(rows).toEqual([["Desk", "Gap"], ["Rates", "4"]]);
  // In the same millisecond, nobody could tell the two apart.
  await expect.poll(() => new Date().toISOString() > updatedAt).toBe(true);
  keep("gaps.csv", { text: "Desk,Gap\nRates,5\n" });
  expect((await read("gaps.csv")).rows[1]).toEqual(["Rates", "5"]);
  expect(await read("gaps.csv", updatedAt)).toEqual({ rows, updatedAt });
  // The report was there first.
  expect(await read("gaps.csv", "2020-01-01T00:00:00.000Z")).toEqual({ rows, updatedAt });

  const daily = `Day,Gap,Share,Note\n2026-12-01,1234.567,=B2/9999 {0.0%},"a ""b"", c"\n\n2026-12-02,=B2*2 {0.0},=B4/9999 {0.0%},\n`;
  const text = `=== Sum ===\nAll\n9\n=== Daily ===\n${daily}`;
  keep("gaps.xlsx", { bytes: (await writeSpreadsheet(text)).bytes });
  expect((await read("gaps.xlsx")).rows).toEqual([["All"], ["9"]]);
  const shown = await read("gaps.xlsx?sheet=Daily");
  expect(shown.rows[1]).toEqual(["12/1/2026", "1234.567", "12.3%", 'a "b", c']);
  const exact = await read("gaps.xlsx?sheet=Daily&y=Share");
  expect(exact.rows[1]![2]).toBe(String(1234.567 / 9999));
  const { series } = await defineGraph(toGraph(exact, { y: ["Gap", "Share"] }));
  expect(series.map(({ formatCode, points }) => [formatCode, points[1]!.y])).toEqual([
    [undefined, 2469.134],
    ["0.0%", (1234.567 * 2) / 9999],
  ]);

  expect(await read("gaps.xlsx?sheet=Gone")).toEqual({ error: { code: "sheet-not-found", detail: "Gone" } });
  expect(await read("gone.csv")).toEqual({ error: { code: "note-not-found", detail: "files/gone.csv" } });
  expect(await read("photo.png")).toEqual({ error: { code: "bad-request" } });
  expect(await read("../PROJECT.md")).toEqual({ error: { code: "bad-request" } });
  expect(await read("../../other/files/gaps.csv")).toEqual({ error: { code: "note-not-found", detail: "other/files/gaps.csv" } });
});

test("bars begin at zero, a line where its values are", { tags: ["PROJ-44"] }, async () => {
  const data = { rows: [["Desk", "Gap"], ["Rates", "100"], ["Credit", "101"]], updatedAt: "" };
  const draw = async (bars: boolean) => {
    const graph = await defineGraph(toGraph(data, { bars }));
    return buildScene(graph, { width: 800, height: 300 }).panels[0]!;
  };
  const [bars, line] = [await draw(true), await draw(false)];
  expect([bars.left!.min, bars.series[0]!.bars.length]).toEqual([0, 2]);
  expect([line.left!.min, line.series[0]!.bars.length]).toEqual([100, 0]);
});
