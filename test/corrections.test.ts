import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Projects } from "../server/projects.ts";
import { localDay } from "../shared/days.ts";
import type { Correction } from "../shared/diagram.ts";
import type { ProjectFile } from "../shared/projects.ts";
import type { UsageReport } from "../shared/usage.ts";
import { azure, changeSetting, FIRST, get, host, post, restartWith, settle } from "./harness.ts";

const NIGHT = `# The nightly run

stage Input, outside
  market Market data | Closing prices | Vendor feed
stage Compute
  loader Loader | Checks the prices
    worker Risk run x8 | Takes the next job | Python

market -> loader | reads at 9 pm
loader -> worker | jobs
main market loader worker
chart worker run.csv?x=Time&y=Left
`;
const AGAIN = "# The recalculation\nstage Compute\n  run Risk run | Only what has changed\n";
const LOADER = "loader Loader | Checks the prices";

let project: string;
let projects: Projects;
/** What the small model answers */
let answer: object | string;

beforeEach(async () => {
  answer = { ask: true };
  await restartWith({ words: ["Done"], judge: () => (typeof answer === "string" ? answer : `So:\n${JSON.stringify(answer)}`) });
  project = (await (await post("/api/projects", { name: "Move the stock" })).json()).id;
  ({ projects } = await host.agent);
  keep("night.diagram", NIGHT);
  keep("again.diagram", AGAIN);
  keep("run.csv", "Time,Left\n21:00,1234\n22:00,0\n");
});

function keep(name: string, text: string) {
  projects.keep(project, { kind: "files", name, content: { text }, replace: true });
}
const read = (file = "files/night.diagram") => projects.read(project, file);
const about = async (file = "files/night.diagram") =>
  (await get<ProjectFile[]>(`/api/projects/${project}/files`)).find((each) => each.file === file)!;
const night = (...lines: string[]) => lines.map((text) => ({ file: "files/night.diagram", text }));
const ask = (parts: object[], text = "Put the checks into a part of their own") =>
  post(`/api/projects/${project}/corrections`, { text, parts, model: FIRST });
const correct = async (parts: object[], text?: string): Promise<Correction | null> => (await ask(parts, text)).json();
const undo = ({ files, looks }: Correction) => post(`/api/projects/${project}/corrections/undo`, { files, looks });

test("a small model changes the lines in question, and nothing else", { tags: ["PROJ-61"] }, async () => {
  answer = {
    lines: {
      A6: "loader Loader | Reads the prices\ncheck Check | Finds gaps",
      A10: "loader -> check | prices\ncheck -> worker | jobs",
      A11: "main market loader check worker",
    },
    said: "The checks have a part of their own",
  };
  const correction = (await correct(night(LOADER)))!;
  expect(read()).toBe(
    NIGHT.replace(`  ${LOADER}`, "  loader Loader | Reads the prices\n  check Check | Finds gaps")
      .replace("loader -> worker | jobs", "loader -> check | prices\ncheck -> worker | jobs")
      .replace("main market loader worker", "main market loader check worker"),
  );
  expect(correction).toEqual({
    said: "The checks have a part of their own",
    tokens: expect.any(Number),
    files: [{ file: "files/night.diagram", version: 2 }],
    looks: [],
  });
  // The user has changed it, and not an expert.
  expect(await about()).not.toHaveProperty("chatId");

  // It got no more than it needs.
  const { text } = azure.judged[0]!;
  expect(azure.judged).toHaveLength(1);
  for (const sent of [`A6 ${LOADER}`, "A9 market -> loader | reads at 9 pm", "A10 loader ->", "A11 main market", "into a part of their own", "The nightly run"]) {
    expect(text).toContain(sent);
  }
  for (const other of ["Market data", "Risk run", "stage Compute", "run.csv", "The recalculation"]) expect(text).not.toContain(other);
  expect(correction.tokens).toBeGreaterThan(0);
  const { records } = await get<UsageReport>(`/api/usage?month=${localDay(new Date()).slice(0, "yyyy-mm".length)}`);
  expect(records).toMatchObject([{ project, expert: null, automatic: false }]);

  expect((await undo(correction)).status).toBe(204);
  expect(read()).toBe(NIGHT);
  expect((await about()).version).toBe(1);
});

test("whoever points at a stage means all of its parts, and without anything, the whole diagram", { tags: ["PROJ-60", "PROJ-61"] }, async () => {
  /** The numbers of the lines that the model got */
  const numbersIn = (index: number) => [...new Set(azure.judged[index]!.text.match(/(?<=\\n)[AB]\d+(?= )/g))].join(" ");
  await correct(night("stage Compute"));
  await correct([{ file: "files/night.diagram" }, { file: "files/again.diagram", text: "run Risk run | Only what has changed" }]);
  await correct(night("market -> loader | reads at 9 pm"));
  expect([numbersIn(0), numbersIn(1), numbersIn(2)]).toEqual([
    "A5 A6 A7 A9 A10 A11 A12",
    "A1 A3 A4 A5 A6 A7 A9 A10 A11 A12 B3",
    "A9",
  ]);
});

test("one undo is for everything that has changed", { tags: ["PROJ-61"] }, async () => {
  await post(`/api/projects/${project}/look`, { file: "files/again.diagram", size: "large" });
  const parts = [...night("worker Risk run x8 | Takes the next job | Python"), { file: "files/again.diagram", text: "run Risk run | Only what has changed" }];
  answer = {
    look: { A: { notes: false }, B: { use: "show", size: "small" } },
    lines: { A7: "worker Risk x8 | Takes the next job | Python", B3: "run Risk | Only what has changed" },
    said: "Both are called Risk",
  };
  const change = async () => (await correct(parts))!;
  const correction = await change();
  // Its line stood further in than the others.
  expect(read()).toBe(NIGHT.replace("Risk run", "Risk"));
  expect(read("files/again.diagram")).toBe(AGAIN.replace("Risk run", "Risk"));
  expect((await about()).look).toEqual({ use: "work", work: { notes: false } });
  const large = { use: "work", work: { size: "large" } };
  expect((await about("files/again.diagram")).look).toEqual({ ...large, use: "show", show: { size: "small" } });
  await undo(correction);
  expect([read(), read("files/again.diagram")]).toEqual([NIGHT, AGAIN]);
  expect(await about()).not.toHaveProperty("look");
  expect((await about("files/again.diagram")).look).toEqual(large);

  // Somebody else goes on with one of them.
  const again = await change();
  await post(`/api/projects/${project}/look`, { file: "files/again.diagram", tech: true });
  expect((await undo(again)).status).toBe(409);
  expect(read()).toBe(NIGHT.replace("Risk run", "Risk"));
  keep("night.diagram", AGAIN);
  const refused = await undo({ ...again, looks: [] });
  expect([refused.status, (await refused.json()).error]).toEqual([409, { code: "note-changed", detail: "files/night.diagram" }]);
  expect(read()).toBe(AGAIN);
});

test("words can be about all diagrams from now on", { tags: ["PROJ-63"] }, async () => {
  answer = { look: { A: { notes: false } }, always: true, said: "No explanations from now on" };
  expect(await correct(night(LOADER))).toMatchObject({ always: { work: { notes: false } }, looks: [{ file: "files/night.diagram" }] });

  // They already see one of them as they want it.
  const again = { file: "files/again.diagram" };
  answer = { always: true, said: "From now on, too" };
  expect(await correct([again])).toBeNull();
  await post(`/api/projects/${project}/look`, { file: again.file, use: "show", size: "large", colours: "main" });
  expect(await correct([again])).toMatchObject({ always: { show: { size: "large" } }, files: [], looks: [] });

  // What isn't about the look is for somebody else.
  answer = { lines: { A6: "loader Reader" }, always: true, said: "It is called Reader everywhere" };
  await post(`/api/projects/${project}/look`, { file: "files/night.diagram", notes: true });
  expect(await correct(night(LOADER))).toBeNull();
  expect(read()).toBe(NIGHT);
});

test("the settings say how all diagrams look, and what is to be in them", { tags: ["PROJ-63", "PROJ-64"] }, async () => {
  await changeSetting("diagramsForWork.notes", false);
  await changeSetting("diagramWishes", "At most ten parts");
  answer = { look: { A: { notes: false } }, said: "No explanations" };
  // It looks like that already.
  expect(await correct(night(LOADER))).toBeNull();
  const { text } = azure.judged[0]!;
  expect(text).toContain("At most ten parts");
  expect(text).toMatch(/looks like \{[^}]*notes[^}]*false/);

  const { id } = await (await post("/api/chats", { model: FIRST, project })).json();
  await post(`/api/chats/${id}/messages`, { text: "Hello", model: FIRST });
  await expect.poll(() => JSON.stringify(azure.requests)).toContain("In diagrams, the user wants: At most ten parts");
  await settle();
  expect((await changeSetting("diagramWishes", "x".repeat(301))).status).toBe(400);
});

describe("nothing changes", () => {
  const said = "Done";
  test.for<[string, object | string]>([
    ["if the model passes it on", { ask: true }],
    ["without an answer that can be read", "I would rather not"],
    ["without a word of what it was", { lines: { A6: "loader Loader" } }],
    ["with a line that the model didn't get", { lines: { A4: "market Market" }, said }],
    ["with a diagram that it didn't get", { look: { B: { notes: false } }, said }],
    ["with a look that there isn't", { look: { A: { size: "huge" } }, said }],
    ["with an arrow to nothing", { lines: { A10: "loader -> gone | jobs" }, said }],
    ["with a part where no stage is", { lines: { A10: "check Check | Finds gaps" }, said }],
    ["with a chart that can't be drawn", { lines: { A11: "main market loader worker\nchart loader gone.csv?x=Time&y=Left" }, said }],
    ["with a chart of no table", { lines: { A11: "main market loader worker\nchart loader photo.png" }, said }],
    ["if everything is as before", { look: { A: { notes: true, use: "work" } }, lines: { A6: LOADER }, said }],
  ])("%s", { tags: ["PROJ-62"] }, async ([, wrong]) => {
    answer = wrong;
    expect(await correct(night(LOADER))).toBeNull();
    expect(read()).toBe(NIGHT);
    expect(await about()).not.toHaveProperty("look");
    expect(azure.judged).toHaveLength(1);
  });

  test("if the model isn't there", { tags: ["PROJ-62"] }, async () => {
    const noted = vi.spyOn(console, "error").mockImplementation(() => {});
    await restartWith({ words: ["Done"], refuse: "into a part of their own" });
    expect(await correct(night(LOADER))).toBeNull();
    expect(noted).toHaveBeenCalledWith("Nobody has corrected a diagram", expect.anything());
  });

  test("about what is no longer there, and nothing secret goes to the model", { tags: ["PROJ-62", "SAFE-13"] }, async () => {
    answer = { look: { A: { notes: false } }, said };
    keep("notes.md", "# Notes\n");
    const others = [night("gone Gone"), [{ file: "files/gone.diagram" }], [{ file: "files/notes.md" }], [...night(LOADER), { file: "files/notes.md", text: "# Notes" }]];
    for (const parts of others) expect(await correct(parts)).toBeNull();
    const token = "ghp_" + "Ab3dE6gH9jKl2nOp5rSt8vWx1zAb4dEf7hJk";
    expect(await correct(night(LOADER), `Write ${token} there`)).toBeNull();
    expect(azure.judged).toEqual([]);
    expect(await about()).not.toHaveProperty("look");
  });
});

test("a diagram that changes meanwhile stays as it is then", { tags: ["PROJ-61"] }, async () => {
  let isAsked = false;
  await restartWith({
    words: ["Done"],
    judge: () => {
      projects.keep(project, { kind: "files", name: "night.diagram", content: { text: AGAIN }, replace: true });
      isAsked = true;
      return JSON.stringify({ lines: { A6: "loader Reader" }, said: "Done" });
    },
  });
  ({ projects } = await host.agent);
  const response = await ask(night(LOADER));
  expect(isAsked).toBe(true);
  expect([response.status, (await response.json()).error.code]).toEqual([409, "note-changed"]);
  expect(read()).toBe(AGAIN);
});
