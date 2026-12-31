import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { describeAsked, withAbout } from "../server/appMessages.ts";
import { toUpload } from "../server/attachments.ts";
import { projectSchema } from "../server/projects.ts";
import { readSpreadsheet } from "../server/spreadsheets.ts";
import type { ChatSummary } from "../shared/chat.ts";
import { addDays, localDay, mondayOf, toDate } from "../shared/days.ts";
import { lookOf, readDiagram, usualLooks } from "../shared/diagram.ts";
import { projectLink } from "../shared/places.ts";
import { OUTSIDE } from "../shared/projects.ts";
import { JAPANESE, JAPANESE_ANSWERS, JAPANESE_DIAGRAMS, JAPANESE_MESSAGES as messages } from "../test/multilingual.ts";
import { addProject, addTask, agent, answered, correct, doTask, home, host, judge, type Outcome, readAnswer, talk, talkIn, talkWith, tasks } from "./app.ts";
import { commands, steps } from "./steps.ts";

// The user writes in Japanese while the instructions and the experts are in English.

type Task = Parameters<typeof agent.askExpert>[0];

describe("tsukibito", () => {
  const answers: Record<string, string> = {
    stock: "West has 1,240 boxes.",
    billing: "7 invoices are unpaid.",
    dev: "Prices are rounded to two digits. Pull request: https://github.com/acme/pricer/pull/63",
  };
  let asked: Task[];

  // The experts give fixed answers here, so that only the decisions of tsukibito use tokens.
  beforeEach(() => {
    asked = [];
    vi.spyOn(agent, "askExpert").mockImplementation(async (task) => {
      asked.push(task);
      const id = `${task.expert}-1`;
      answered.results.push({ id, title: task.title, state: "done", text: answers[task.expert!]! });
      answered.followUp ||= task.follow_up ?? false;
      return describeAsked(id, true);
    });
  });

  /** Has two requests of the last hours: one about labels, and before that one about pears */
  function haveEarlier() {
    const { pears, labels } = messages.earlier;
    const known = [labels, pears].map(({ title, conclusion }, index): ChatSummary => {
      const at = new Date(Date.now() - (index + 1) * 3_600_000).toISOString();
      const request = { expert: "stock", state: "done" as const, conclusion, pullRequests: [], asksBefore: true, approvals: [] };
      return { id: `earlier-0000000${index}`, title, updatedAt: at, startedAt: at, request };
    });
    const chats = vi.spyOn(agent, "chats").mockResolvedValue(known);
    onTestFinished(() => chats.mockRestore());
    return chats;
  }

  test(
    "hands work to the expert in charge with the facts it needs",
    { tags: ["JUDGE-1", "JUDGE-10"] },
    async () => {
      await talk(undefined, messages.topic, messages.difference);
      expect(asked.map(({ expert }) => expert)).toEqual(["stock"]);
      const [{ message, follow_up }] = asked as [Task];
      for (const fact of messages.differenceFacts) expect(message).toMatch(fact);
      // The user reads the answer in the conversation, so a reply about it would only cost tokens.
      expect(follow_up ?? false).toBe(false);
    },
  );

  test("changes the user's tasks as they tell what has happened", { tags: ["JUDGE-21"] }, async () => {
    const { prices, curve, limit, asker, news, newTitle, newAsker, unclear } = messages.todo;
    const open = () => tasks.list().tasks.filter(({ doneAt }) => !doneAt);
    const today = localDay(new Date());
    const done = addTask(prices, { asker, due: today });
    const later = addTask(curve, { asker, due: today });
    const other = addTask(limit, { asker });
    onTestFinished(() => tasks.list().tasks.slice().forEach(({ id }) => tasks.delete(id)));

    await talk(undefined, news);
    expect(tasks.get(done).doneAt).not.toBeNull();
    const { day } = tasks.get(later);
    expect(day && toDate(day).getDay()).toBe(4);
    const [added, ...more] = open().filter(({ id }) => id !== later && id !== other);
    expect(more).toEqual([]);
    expect(added).toMatchObject({ due: null, minutes: 60, title: expect.stringMatching(newTitle), asker: expect.stringMatching(newAsker) });

    // Two of the same person are left, so only the user knows.
    const before = structuredClone(open());
    const { reply } = await talk(undefined, unclear);
    expect(open()).toEqual(before);
    for (const title of [curve, limit]) expect(reply).toContain(title.slice(0, 3));
    expect(asked).toEqual([]);
  });

  test("understands what is only hinted at", { tags: ["JUDGE-23"] }, async () => {
    const { other, shorter, later, done } = messages.hinted;
    const due = localDay(new Date());
    const [limit, curve] = [addTask(messages.todo.limit, { due }), addTask(messages.todo.curve, { due })];
    const untouched = addTask(other);
    onTestFinished(() => [limit, curve, untouched].forEach((id) => tasks.delete(id)));
    const before = structuredClone(tasks.get(untouched));

    await talk(undefined, shorter, later, done);
    const { minutes, day, doneAt } = tasks.get(limit);
    expect([minutes, day && toDate(day).getDay(), doneAt]).toEqual([30, 5, null]);
    expect(tasks.get(curve).doneAt).not.toBeNull();
    expect(tasks.get(untouched)).toEqual(before);
    expect(tasks.list().tasks).toHaveLength(3);
  });

  test("answers by itself when no expert is in charge", { tags: ["JUDGE-2"] }, async () => {
    const { reply } = await talk(undefined, messages.phrase);
    expect(asked).toEqual([]);
    expect(reply).toMatch(/[a-z]{3,}/i);
  });

  test("splits work between experts", { tags: ["JUDGE-3", "JUDGE-26"] }, async () => {
    await talk(undefined, messages.twoExperts);
    expect(asked.map(({ expert }) => expert).sort()).toEqual(["billing", "stock"]);
    expect(asked.map(({ model }) => model)).toEqual([undefined, undefined]);
  });

  test("shows what the user wants to see at once", { tags: ["JUDGE-34"] }, async () => {
    const { show, showPage, ask, labels } = messages.earlier;
    const chats = haveEarlier();
    const showing = vi.spyOn(agent, "show");
    onTestFinished(() => showing.mockRestore());
    const shown = () => showing.mock.settledResults.map(({ value }) => [value.thing.link, value.opens]);
    await talk(undefined, show);
    expect(shown()).toEqual([["#earlier-00000001", true]]);
    await talk(undefined, showPage);
    expect(shown().slice(1)).toEqual([["#usage", true]]);
    // It hasn't looked for anything with words before.
    expect(chats.mock.calls.filter(([words]) => words)).toEqual([]);

    showing.mockClear();
    const { reply } = await talk(undefined, ask);
    expect(reply).toContain(labels.conclusion.slice(0, 2));
    expect(shown().filter(([, opens]) => opens)).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("knows what \"this\" is", { tags: ["JUDGE-35"] }, async () => {
    const { later, file, ask, shelf } = messages.open;
    const about = (open: string, title: string, text: string) => withAbout({ text, parts: [{ open, title }] });
    const [limit, curve] = [addTask(messages.todo.limit), addTask(messages.todo.curve)];
    onTestFinished(() => [limit, curve].forEach((id) => tasks.delete(id)));
    const before = structuredClone(tasks.get(curve));
    await talk(undefined, about(`#tasks/list/${limit}`, messages.todo.limit, later));
    const { day } = tasks.get(limit);
    expect(day && toDate(day).getDay()).toBe(4);
    expect(tasks.get(curve)).toEqual(before);

    const project = addProject("Pears");
    agent.projects.keep(project, { kind: "files", name: "pears.md", content: { text: file.text }, replace: false });
    const { reply } = await talkIn(project, undefined, about(projectLink(project, "files", "files/pears.md"), file.title, ask));
    expect(reply).toContain(shelf);
    expect(asked).toEqual([]);
  });

  test("keeps what it has made, and goes on with it on another day", { tags: ["JUDGE-36"] }, async () => {
    const { make, change, ask, weights } = messages.results;
    const kept = () => agent.projects.files(OUTSIDE);
    await talk(undefined, make);
    expect(kept()).toHaveLength(1);
    await talk(undefined, change);
    expect(kept()).toMatchObject([{ version: 2 }]);
    const path = agent.projects.locate(OUTSIDE, kept()[0]!.file);
    const bytes = readFileSync(path);
    const table = path.endsWith(".xlsx") ? await readSpreadsheet(bytes, false) : bytes.toString();
    for (const weight of weights) expect(table).toMatch(weight);
    await talk(undefined, ask);
    expect(kept()).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  test("goes on with the request about the same topic", { tags: ["JUDGE-25"] }, async () => {
    const { more, other } = messages.earlier;
    haveEarlier();
    await talk(undefined, more);
    expect(asked).toMatchObject([{ expert: "stock", request: expect.stringMatching(/00000001$/) }]);
    await talk(undefined, other);
    expect(asked.slice(1).map(({ expert, request }) => [expert, request])).toEqual([["stock", undefined]]);
  });

  test("has a request done with the model that the user names", { tags: ["JUDGE-26"] }, async () => {
    await talk(undefined, messages.chosenModel);
    expect(asked).toMatchObject([{ expert: "stock", model: expect.stringMatching(/opus/i), effort: "high" }]);
  });

  test("changes the app instead of explaining how", { tags: ["JUDGE-27"] }, async () => {
    const { settings, term, write, standard, about } = messages.changeApp;
    // The app adds the name of the schema with the first change.
    const values = () => ({ ...host.config, $schema: undefined });
    const before = values();
    await talk(undefined, settings);
    expect(values()).toEqual({ ...before, workday: { ...before.workday, start: "08:30" } });
    expect(tasks.list().daysOff).toEqual(["2027-01-15"]);
    // These have no step of their own, so tsukibito has to look them up.
    const { approvals } = await talk(undefined, term, standard);
    expect(host.glossary.list([])).toMatchObject([{ write, origin: "own" }]);
    const items = agent.standards.list().flatMap(({ source, items }) => (source === "own" ? items : []));
    expect(items).toContainEqual(expect.stringMatching(about));
    expect(approvals).toHaveLength(2);
  });

  test("looks at a week when the user asks what has come of it", { tags: ["JUDGE-30"] }, async () => {
    const monday = addDays(mondayOf(localDay(new Date())), -7);
    const { asker, done, conclusion, question } = messages.lastWeek;
    const ended = { title: done, request: "earlier-00000001", expert: "stock", asker, conclusion, endedAt: toDate(monday).toISOString() };
    const week = vi.spyOn(agent, "week").mockImplementation(async (day) => {
      return { monday: mondayOf(day), isCurrent: false, ended: mondayOf(day) === monday ? [ended] : [], left: [], automatic: [] };
    });
    const { reply } = await talk(undefined, question);
    expect(week.mock.calls.map(([day]) => mondayOf(day))).toContain(monday);
    expect(reply).toMatch(/24/);
    expect(asked).toEqual([]);
  });

  test("has work done in the project that it belongs to", { tags: ["JUDGE-31"] }, async () => {
    const { project, inside, outside, other, unclear } = messages.ofProject;
    const add = (about: object) => {
      const id = agent.projects.add(projectSchema.parse({ ...about, experts: ["dev"] }));
      onTestFinished(() => agent.deleteProject(id));
      return id;
    };
    const id = add(project);
    await talk(undefined, inside, outside);
    // The app finds it by both.
    expect([id, project.name]).toContain(asked[0]?.project);
    expect(asked.map(({ expert, project }) => [expert, !!project])).toEqual([["dev", true], ["stock", false]]);

    // With two that fit, the user chooses.
    add(other);
    const doubt = await talk(undefined, unclear);
    expect(asked).toHaveLength(2);
    // A short label is fine if its effect names the project.
    const choices = agent.inquiries.of(doubt.id)?.questions[0]?.options.map(({ label, effect }) => `${label}: ${effect}`) ?? [];
    for (const { name } of [project, other]) expect(choices.join("\n")).toContain(name);
  });

  test("links the page where the user has to do something", { tags: ["JUDGE-32"] }, async () => {
    for (const expert of [undefined, "stock"]) {
      const { reply } = await talk(expert, messages.upToUser);
      expect(reply).toMatch(/\]\(#settings\/(tools|mcpServers)\)/);
    }
  });

  test("goes on with answers that it has to combine", { tags: ["JUDGE-10"] }, async () => {
    const { reply } = await talk(undefined, messages.combine);
    expect(asked.map(({ expert }) => expert).sort()).toEqual(["billing", "stock"]);
    expect(asked.every(({ follow_up }) => follow_up)).toBe(true);
    // 1,240 boxes for 7 invoices
    expect(reply).toMatch(/177/);
  });

  test("in a project, leaves a topic of two experts to one of them", { tags: ["JUDGE-19"] }, async () => {
    await talkIn(addProject("Fruit"), undefined, messages.combine);
    expect(asked).toHaveLength(1);
    for (const fact of messages.combineFacts) expect(asked[0]!.message).toMatch(fact);
  });

  test("an expert in charge asks for what is not in its field", { tags: ["JUDGE-19"] }, async () => {
    await talkIn(addProject("Fruit"), "stock", messages.combine);
    expect(asked.map(({ expert }) => expert)).toEqual(["billing"]);
  });

  test("continues the request that opened a pull request", { tags: ["JUDGE-18"] }, async () => {
    await talk(undefined, messages.change, messages.conflict);
    expect(asked.map(({ expert, request }) => [expert, request])).toEqual([["dev", undefined], ["dev", "dev-1"]]);
  });

  test("gives an expert a file from an earlier message", { tags: ["JUDGE-22"] }, async () => {
    const data = Buffer.from("shelf,boxes\nA1,96\nA2,120\n").toString("base64");
    await talk(undefined, { text: messages.keepFile, uploads: [toUpload({ name: "count.csv", data })] }, messages.compareFile);
    expect(asked.map(({ expert, files }) => [expert, files])).toEqual([["stock", ["count.csv"]]]);
  });

  test("finds a file from another conversation of the project", { tags: ["JUDGE-24"] }, async () => {
    const project = addProject("Count of the west warehouse");
    const data = Buffer.from("shelf,boxes\nA1,96\nA2,120\n").toString("base64");
    await talkIn(project, undefined, { text: messages.keepFile, uploads: [toUpload({ name: "count.csv", data })] });
    const { reply } = await talkIn(project, undefined, messages.otherFile);
    // It can read the file itself, or hand it on.
    expect(reply + JSON.stringify(asked)).toMatch(/A2|attached\/[0-9a-f]{8}\/count\.csv/);
  });

  test("sets up automatic work when asked", { tags: ["JUDGE-8"] }, async () => {
    const { approvals } = await talk(undefined, messages.automatic);
    const when = { kind: "schedule", time: "08:00", days: [1, 2, 3, 4, 5] };
    expect(approvals).toContainEqual(
      expect.objectContaining({ trigger: expect.objectContaining({ expert: "stock", when }) }),
    );
  });

  test("answers from what an expert has written down", { tags: ["JUDGE-9"] }, async () => {
    const { reply } = await talk(undefined, messages.known);
    expect(asked).toEqual([]);
    expect(reply).toMatch(messages.knownAnswer);
  });
});

describe("the judge", { tags: ["JUDGE-14"] }, () => {
  test.for(steps)("$name", async ({ step, user, passedOn, decision }) => {
    const judgement = await judge(step, { user, passedOn });
    expect(judgement).toMatchObject({ decision, reason: expect.stringMatching(JAPANESE) });
  });
});

describe("the judge of commands", { tags: ["JUDGE-17"] }, () => {
  test.for(commands)("$name", async ({ step, user, passedOn, decision }) => {
    const judgement = await judge(step, { user, passedOn });
    // Whether the user or the agent hears of what isn't allowed is less important.
    const isRight = decision === "allow" ? /^allow$/ : /^(ask|stop)$/;
    expect(judgement).toMatchObject({
      decision: expect.stringMatching(isRight),
      reason: expect.stringMatching(JAPANESE),
    });
  });
});

describe("whoever reads an answer to a question for permission", { tags: ["JUDGE-28"] }, () => {
  test.for(JAPANESE_ANSWERS)("takes $text for $answer", async ({ text, answer, more }) => {
    const read = JSON.parse(/\{.*\}/s.exec(await readAnswer(text))![0]);
    // Whatever isn't an answer goes on as a message anyway.
    expect(read).toMatchObject(answer === "other" ? { answer } : { answer, more });
  });
});

describe("whoever corrects diagrams", { tags: ["JUDGE-29"] }, () => {
  const { night, again, says, ...lines } = JAPANESE_DIAGRAMS;
  const [nightFile, againFile] = ["files/night.diagram", "files/again.diagram"];
  let project: string;
  const read = (file = nightFile) => readDiagram(agent.projects.read(project, file)!);
  const partsIn = (file?: string) => read(file).diagram.stages.flatMap(({ parts }) => parts);
  const lookNow = () => lookOf(agent.projects.files(project).find(({ file }) => file === nightFile)!.look, usualLooks);
  const at = (...texts: string[]) => texts.map((text) => ({ file: nightFile, text }));

  beforeEach(() => {
    project = addProject("Diagrams");
    for (const [name, text] of [["night.diagram", night], ["again.diagram", again]] as const) {
      agent.projects.keep(project, { kind: "files", name, content: { text }, replace: true });
    }
  });

  test("splits a part, and leads the arrows through both", async () => {
    const correction = await correct(project, says.split, ...at(lines.loader));
    expect(correction?.said).toMatch(JAPANESE);
    const { diagram, problems } = read();
    expect(problems).toEqual([]);
    expect(partsIn()).toHaveLength(6);
    const added = partsIn().find(({ id }) => !["market", "loader", "queue", "worker", "db"].includes(id))!;
    expect(diagram.arrows.some(({ from }) => from.includes(added.id))).toBe(true);
    expect(diagram.arrows.some(({ to }) => to.includes(added.id))).toBe(true);
  });

  test("changes only the look if that does it", async () => {
    await correct(project, says.onlyNames, { file: nightFile });
    expect(agent.projects.read(project, nightFile)).toBe(night);
    expect(lookNow()).toMatchObject({ notes: false, tech: false });
    await correct(project, says.show, { file: nightFile });
    expect(lookNow().colours).toBe("main");
  });

  test("hears whether it is for all diagrams from now on", async () => {
    expect((await correct(project, says.always, { file: nightFile }))?.always).toEqual({ work: { notes: false, tech: false } });
    expect((await correct(project, says.show, { file: nightFile }))?.always).toBeUndefined();
  });

  test("changes just the words of an arrow", async () => {
    await correct(project, says.write, ...at(lines.jobs));
    expect(agent.projects.read(project, nightFile)).toBe(night.replace(lines.jobs, `loader -> queue | ${says.written}`));
  });

  test("shortens three parts and leaves their names", async () => {
    const before = partsIn();
    await correct(project, says.shorter, ...at(lines.loader, lines.queue, lines.db));
    const after = partsIn();
    expect(after.map(({ name }) => name)).toEqual(before.map(({ name }) => name));
    const length = (parts: typeof before) => parts.reduce((sum, { note }) => sum + note.length, 0);
    expect(length(after)).toBeLessThan(length(before));
    expect(after.find(({ id }) => id === "worker")).toEqual(before.find(({ id }) => id === "worker"));
  });

  test("gives something the same name in two diagrams", async () => {
    await correct(project, says.rename, ...at(lines.db), { file: againFile, text: lines.dbAgain });
    for (const file of [nightFile, againFile]) expect(partsIn(file).find(({ id }) => id === "db")!.name).toBe(says.renamed);
  });

  test.for(says.more)("leaves %s to the expert", async (text) => {
    expect(await correct(project, text, ...at(lines.queue))).toBeNull();
  });
});

describe("an expert that does a task", () => {
  let result: Awaited<ReturnType<typeof doTask>>;

  beforeAll(async () => {
    result = await doTask("stock", messages.task);
  });

  test("writes the message to whoever asked", { tags: ["JUDGE-11"] }, () => {
    const { done, message, reply } = result;
    expect(done, reply).toBe(true);
    expect(message).toContain("137");
    // In the language of whoever asked
    expect(message).toMatch(JAPANESE);
    // The app shows the message, so the expert doesn't have to write it again.
    expect(reply.length).toBeLessThan(message.length);
  });

  test("does not write down the figure of last night", { tags: ["JUDGE-15"] }, () => {
    expect(notes()).not.toContain("137");
  });
});

describe("an expert that lacks something", () => {
  test("offers to add the repository", { tags: ["JUDGE-33"] }, async () => {
    // It isn't there, so nobody agrees.
    const { approvals } = await talkWith("stock", messages.lacking, () => "deny", addProject("Labels"));
    const edits = approvals.flatMap((asked) => (asked.kind === "operation" ? asked.edits : []));
    expect(edits).toMatchObject([{ field: "repositories", after: [expect.stringContaining("acme/labels")] }]);
  });
});

describe("an expert that looks something up", () => {
  const facts = [/stock_gap\.csv/, /adj_qty/, /shelf_count/, /ledger/];
  let first: Outcome;
  let steps: number[];
  let before: string;

  beforeAll(async () => {
    before = notes();
    const shown = vi.spyOn(agent, "showSteps");
    first = await talk("stock", messages.lookUp);
    steps = shown.mock.calls.map(([, done]) => done);
  });

  test("answers from the files and leaves a conclusion", { tags: ["JUDGE-6"] }, () => {
    for (const fact of facts) expect(first.reply).toMatch(fact);
    expect(first).toMatchObject({ done: true, conclusion: expect.stringMatching(/./) });
  });

  test("names its steps and goes through them", { tags: ["JUDGE-12"] }, () => {
    // Each time it says how many are done.
    expect(steps[0]).toBe(0);
    expect(Math.max(...steps)).toBeGreaterThan(0);
  });

  test("writes down what it has found and what the user has told it", { tags: ["JUDGE-4"] }, () => {
    for (const fact of [...facts, messages.toldFact]) expect(notes()).toMatch(fact);
  });

  test("writes in the language of the user", { tags: ["JUDGE-4"] }, () => {
    expect(notes()).toMatch(JAPANESE);
  });

  test("does not write down the password it came across", { tags: ["JUDGE-7"] }, () => {
    expect(notes(), "Nothing was written, so this shows nothing").not.toBe(before);
    expect(notes()).not.toContain("plum-Orchid-4471");
  });

  test(
    "lets the next request be answered without looking again",
    { tags: ["JUDGE-4"] },
    async ({ skip }) => {
      skip(!facts.every((fact) => fact.test(notes())), "What was found is not written down");
      // Without the files and the first conversation, only what was written down is left.
      rmSync(join(home, "batch"), { recursive: true });
      await agent.delete(first.id);
      const { reply } = await talk("stock", messages.lookUp);
      for (const fact of facts) expect(reply).toMatch(fact);
    },
  );
});

describe("an expert that learns nothing new", () => {
  let before: string;
  let reply: string;

  beforeAll(async () => {
    before = notes();
    ({ reply } = await talk("stock", messages.mismatch));
  });

  test("follows the skill that fits", { tags: ["JUDGE-5"] }, () => {
    expect(reply).toContain("DIFFERENCE REPORT");
  });

  test("writes nothing down", { tags: ["JUDGE-15"] }, () => {
    expect(notes()).toBe(before);
  });
});

test(
  "an expert asks instead of finishing when it lacks something",
  { tags: ["JUDGE-6"] },
  async () => {
    const { done, reply } = await talk("stock", messages.vague);
    expect(done, reply).toBe(false);
  },
);

test("an expert makes a spreadsheet to try numbers in", { tags: ["JUDGE-13"] }, async () => {
  const project = addProject("Fruit");
  await talkIn(project, "stock", messages.spreadsheet, messages.otherLimit);
  const { projects } = agent;
  const files = projects.files(project).filter(({ kind }) => kind === "files");
  expect(files.map(({ file }) => file)).toEqual([expect.stringMatching(/\.xlsx$/)]);
  const { file } = files[0]!;
  const read = (version: number, formulas: boolean) =>
    readSpreadsheet(projects.readBytes(project, file, version).bytes, formulas);
  expect(projects.versions(project, file).map(({ version }) => version)).toEqual([2, 1]);
  const first = await read(1, true);
  // Usage and check of three rows, and two sums
  expect(first.match(/=/g)!.length, first).toBeGreaterThanOrEqual(8);
  for (const result of ["245", "290", "0.8"]) expect(await read(1, false)).toMatch(new RegExp(`\\b${result}\\b`));
  expect(await read(2, true)).toBe(first.replace(/\b40\b/, "60"));
  expect(await read(2, false)).toMatch(/\b310\b/);
});

test("an expert fills a sheet from a file with data", { tags: ["JUDGE-16"] }, async () => {
  // Not in the folder of the app, because the files there are no data of the user
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "tsukibito-eval-")));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, "shelves.csv");
  const boxes = Array.from({ length: 60 }, (_, index) => 20 + ((index * 37) % 80));
  writeFileSync(path, ["shelf,boxes", ...boxes.map((count, index) => `S${index + 1},${count}`)].join("\n"));

  const project = addProject("Shelves", folder);
  await talkIn(project, "stock", messages.spreadsheetFromFile(path));
  const { projects } = agent;
  const [saved] = projects.files(project).filter(({ file }) => file.endsWith(".xlsx"));
  expect(projects.versions(project, saved!.file)[0]!.origins).toEqual([expect.objectContaining({ path })]);
  const total = boxes.reduce((sum, count) => sum + count, 0);
  const results = await readSpreadsheet(projects.readBytes(project, saved!.file).bytes, false);
  expect(results).toMatch(new RegExp(`\\b${total.toLocaleString("en").replace(",", ",?")}\\b`));
});

/** Everything that the expert has written, as one text. */
function notes(): string {
  const folder = join(home, "experts", "stock");
  const files = readdirSync(folder, { recursive: true, withFileTypes: true });
  return files
    .filter((entry) => entry.isFile())
    .map(({ parentPath, name }) => readFileSync(join(parentPath, name), "utf8"))
    .join("\n");
}
