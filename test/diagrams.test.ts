import { describe, expect, test } from "vitest";
import { changeLook, lookOf, readDiagram, usualLooks, type DiagramLook } from "../shared/diagram.ts";
import type { ProjectFile } from "../shared/projects.ts";
import { layOut, takenBy, type Box, type PlacedArrow, type PlacedPart } from "../web/diagramLayout.ts";
import { faultsIn, makeUp, measure, partsOf } from "./diagrams.ts";
import { get, host, post } from "./harness.ts";

const NIGHT = `# The nightly run

stage Input, outside
  market Market data | Closing prices | Vendor feed
  books  Books
stage Compute
  loader Loader | Checks the prices
  worker Risk run x8 | Takes the next job | Python

market, books -> loader | reads at 9 pm
loader -> worker | jobs
main market loader worker
chart worker run.csv?x=Time&y=Left
`;

const lay = (text: string, look: Partial<DiagramLook> = {}, room = 900) =>
  layOut(readDiagram(text).diagram, { ...usualLooks.work, ...look }, measure, room);

test("a diagram is read from its text", { tags: ["PROJ-55"] }, () => {
  const { diagram, problems } = readDiagram(NIGHT);
  expect(problems).toEqual([]);
  expect(diagram).toEqual({
    title: "The nightly run",
    stages: [
      {
        name: "Input",
        outside: true,
        line: 3,
        parts: [
          { id: "market", name: "Market data", note: "Closing prices", tech: "Vendor feed", line: 4 },
          { id: "books", name: "Books", note: "", tech: "", line: 5 },
        ],
      },
      {
        name: "Compute",
        outside: false,
        line: 6,
        parts: [
          { id: "loader", name: "Loader", note: "Checks the prices", tech: "", line: 7 },
          { id: "worker", name: "Risk run", many: 8, note: "Takes the next job", tech: "Python", chart: "run.csv?x=Time&y=Left", line: 8 },
        ],
      },
    ],
    arrows: [
      { from: ["market", "books"], to: ["loader"], says: "reads at 9 pm", line: 10 },
      { from: ["loader"], to: ["worker"], says: "jobs", line: 11 },
    ],
    main: ["market", "loader", "worker"],
  });
  // Further in, these words name parts.
  const words = "stage One\n  stage First step\n  main Main step\n\tchart Chart step\nstage -> main, chart";
  expect(partsOf(readDiagram(words).diagram).map(({ name }) => name)).toEqual(["First step", "Main step", "Chart step"]);
  expect(readDiagram(words.replaceAll("\n", "\r\n"))).toEqual(readDiagram(words));
});

test("what can't be read is named", { tags: ["PROJ-56"] }, () => {
  const text = `early Early
# One
# Two
stage First
  a Part A
  a Again
  alone
  c | without a name
a -> gone, b
b -> b | asks
a -> | nothing
main a lost
chart a
chart nobody a.csv
stage Second
  b Part B
stage Empty`;
  const { diagram, problems } = readDiagram(text);
  expect(problems.map(({ line, reason, detail }) => [line, reason, detail])).toEqual([
    [1, "no-stage", "early"],
    [3, "unclear", undefined],
    [6, "same-part", "a"],
    [7, "unclear", undefined],
    [8, "unclear", undefined],
    [9, "unknown-part", "gone"],
    [10, "own-arrow", "b"],
    [11, "unclear", undefined],
    [12, "unknown-part", "lost"],
    [13, "unclear", undefined],
    [14, "unknown-part", "nobody"],
  ]);
  expect(problems[2]!.text).toBe("a Again");
  expect(diagram.arrows).toEqual([{ from: ["a"], to: ["b"], says: "", line: 9 }]);
  expect(diagram.main).toEqual(["a"]);
  expect(diagram.stages.map(({ name }) => name)).toEqual(["First", "Second"]);
});

describe.for(["right", "down"] as const)("from the first stage to the %s", (direction) => {
  const colours = ["none", "main", "stage"] as const;
  const sizes = ["small", "medium", "large"] as const;

  test("nothing stands on anything else", { tags: ["PROJ-55"] }, () => {
    const found = Array.from({ length: 300 }, (_, seed) => {
      const { diagram, problems } = readDiagram(makeUp(seed));
      expect(problems).toEqual([]);
      const look = { ...usualLooks.work, direction, colours: colours[seed % 3]!, size: sizes[seed % 3]! };
      return faultsIn(layOut(diagram, look, measure, 900)).map((fault) => `${seed}: ${fault}`);
    });
    expect(found.flat()).toEqual([]);
  });
});

test("a diagram goes to the right where it fits", { tags: ["PROJ-55"] }, () => {
  const long = `${NIGHT}stage Output\n  report Report | For the desks\nworker -> report | results`;
  const wide = lay(long);
  const narrow = 400;
  expect([wide.direction, lay(long, {}, narrow).direction]).toEqual(["right", "down"]);
  expect(lay(long, {}, wide.width * 0.8).direction).toBe("right");
  expect([lay(long, { direction: "right" }, narrow).direction, lay(long, { direction: "down" }).direction]).toEqual(["right", "down"]);
});

test("the look decides what is drawn", { tags: ["PROJ-57", "PROJ-58"] }, () => {
  const kinds = (look: Partial<DiagramLook>) => new Set(lay(NIGHT, look).parts.flatMap(({ lines }) => lines.map(({ kind }) => kind)));
  expect(kinds({})).toEqual(new Set(["name", "note", "tech"]));
  expect(kinds({ notes: false, tech: false })).toEqual(new Set(["name"]));
  const [plain, large] = [lay(NIGHT), lay(NIGHT, { size: "large" })];
  expect(large.height).toBeGreaterThan(plain.height);
  expect(plain.parts.some(({ chart, isMain }) => chart || isMain)).toBe(false);
  const shown = lay(NIGHT, { charts: true, colours: "main" });
  expect(shown.parts.map(({ isMain, chart }) => [isMain, chart !== null])).toEqual([
    // It is on the way, but not of the system.
    [false, false],
    [false, false],
    [true, false],
    [true, true],
  ]);
  expect(shown.arrows.map(({ lines }) => lines.map(({ isMain }) => isMain))).toEqual([[true, false], [true]]);

  expect(lookOf(undefined, usualLooks)).toEqual(usualLooks.work);
  expect(changeLook(undefined, { size: "large" })).toEqual({ use: "work", work: { size: "large" } });
  const chosen = changeLook({ use: "show", work: { notes: false }, show: { tech: true } }, { size: "large" });
  expect(lookOf(chosen, usualLooks)).toEqual({ ...usualLooks.show, tech: true, size: "large" });
  expect(changeLook(chosen, { use: "work" })).toEqual({ ...chosen, use: "work" });
});

test("a frame takes the parts in it as a whole, or else arrows", { tags: ["PROJ-60"] }, () => {
  const layout = lay(`${NIGHT}books -> worker\n`);
  const taken = (frame: Box) => {
    const { parts, arrows } = takenBy(frame, layout);
    return [parts.map(({ part }) => part.id), arrows.map(({ arrow }) => arrow.line)];
  };
  const around = ({ x, y, width, height }: Box, edge = 1) => ({ x: x - edge, y: y - edge, width: width + 2 * edge, height: height + 2 * edge });
  const all = { x: 0, y: 0, width: layout.width, height: layout.height };
  expect(taken(all)).toEqual([["market", "books", "loader", "worker"], []]);
  const [market] = layout.parts as [PlacedPart];
  expect(taken(around(market))).toEqual([["market"], []]);
  expect(taken(around(market, -2))).toEqual([[], []]);
  const [reads, , silent] = layout.arrows as [PlacedArrow, PlacedArrow, PlacedArrow];
  expect(taken(around(reads.label!))).toEqual([[], [10]]);
  // Without words, it is the line that counts.
  const [xs, ys] = [silent.lines[0]!.points.map(({ x }) => x), silent.lines[0]!.points.map(({ y }) => y)];
  const line = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  expect(silent.arrow.line).toBe(14);
  expect(takenBy(around(line), { ...layout, parts: [] }).arrows).toContain(silent);
  expect(takenBy({ ...line, width: line.width / 2 }, { ...layout, parts: [] }).arrows).not.toContain(silent);
});

test("the look of a diagram stays with its file", { tags: ["PROJ-57", "PROJ-55"] }, async () => {
  const { id } = await (await post("/api/projects", { name: "Move the stock" })).json();
  const { projects } = await host.agent;
  const keep = (text: string) => projects.keep(id, { kind: "files", name: "night.diagram", content: { text }, replace: true });
  const files = () => get<ProjectFile[]>(`/api/projects/${id}/files`);
  const choose = (change: object, file = "files/night.diagram") => post(`/api/projects/${id}/look`, { file, ...change });
  keep(NIGHT);
  expect((await files())[0]).toMatchObject({ title: "The nightly run", version: 1 });
  expect((await files())[0]).not.toHaveProperty("look");

  await choose({ size: "large" });
  await choose({ use: "show", notes: false });
  expect((await choose({ colours: "stage" })).status).toBe(204);
  const look = { use: "show", work: { size: "large" }, show: { notes: false, colours: "stage" } };
  projects.pin(id, "files/night.diagram", true);
  keep(NIGHT.replace("9 pm", "10 pm"));
  expect((await files())[0]).toMatchObject({ version: 2, look, pinned: true });
  projects.takeBack(id, { file: "files/night.diagram", version: 2 });
  expect((await files())[0]).toMatchObject({ version: 1, look, pinned: true });
  projects.pin(id, "files/night.diagram", false);
  expect((await files())[0]).toMatchObject({ look });
  expect(projects.versions(id, "files/night.diagram")[0]).not.toHaveProperty("look");

  for (const wrong of [{ use: "other" }, { size: "huge" }, { more: true }]) expect((await choose(wrong)).status).toBe(400);
  expect((await choose({ notes: true }, "files/gone.diagram")).status).toBe(404);
  expect((await choose({ notes: true }, "files/gone.csv")).status).toBe(400);
});
