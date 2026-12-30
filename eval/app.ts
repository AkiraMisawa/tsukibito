import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, type RunnerTask, vi } from "vitest";
import type { Agent } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { withReport } from "../server/appMessages.ts";
import type { Upload } from "../server/attachments.ts";
import type { Chat } from "../server/chat.ts";
import { configPath, copilotDirectory, homeDirectory, loadConfig } from "../server/config.ts";
import { Host } from "../server/host.ts";
import type { Judgement, Order } from "../server/judge.ts";
import { projectSchema } from "../server/projects.ts";
import type { Tasks } from "../server/tasks.ts";
import { addUsage, type Approval, type Decision, emptyChat, type RequestResult } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import type { Correction } from "../shared/diagram.ts";
import type { FilePart } from "../shared/inquiries.ts";
import { en } from "../shared/locales/en.ts";
import type { Step } from "../shared/permissions.ts";
import { explain } from "../shared/problems.ts";
import type { TaskDraft } from "../shared/tasks.ts";

// Runs the real app with a real model, using the models and the login of the person who runs it.
// Everything else, such as experts and history, lives in a temporary folder. It is thrown away
// unless a check fails, because it shows what the experts read and wrote.

export let home: string;
export let host: Host;
export let agent: Agent;
let model: string;
export let tasks: Tasks;

let total = emptyChat.usage;
/** How long each message to tsukibito or an expert took, in seconds */
const waits: { shown: string; whole: string }[] = [];

beforeAll(async () => {
  const own = homeDirectory();
  const { azure, copilot, claude, defaultModel, defaultEffort } = loadConfig(own);
  home = mkdtempSync(join(tmpdir(), "tsukibito-eval-"));
  cpSync(join(import.meta.dirname, "data"), home, { recursive: true });
  const login = join(copilotDirectory(own), "config.json");
  if (existsSync(login)) cpSync(login, join(copilotDirectory(home), "config.json"));

  // Each case answers the questions itself.
  const permissions = { mode: "allowlist" };
  const experts = { stock: { folders: { "../../batch": join(home, "batch") } } };
  writeFileSync(configPath(home), JSON.stringify({ azure, copilot, claude, defaultModel, defaultEffort, experts, permissions }));
  host = await Host.start(home);
  // tsukibito uses the routes. Nobody looks at the pages.
  createApp(host, home);
  agent = await host.agent;
  tasks = host.tasks;
  model = await chooseModel(process.env.EVAL_MODEL);
  console.log(`Model: ${model}`);
});

afterAll(async ({}, suite) => {
  await host?.stop();
  const failed = suite.tasks.some(hasFailed);
  const thrownAway = failed ? join(copilotDirectory(home), "config.json") : home;
  rmSync(thrownAway, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (failed) console.log(`Kept for a closer look, without the login: ${home}`);
  const { input, cached, output, credits, models } = total;
  console.log(`Answered by: ${models.join(", ")}`);
  const waited = waits.map(({ shown, whole }) => `${shown} of ${whole}`).join(", ");
  console.log(`Seconds until the user saw a word or a change, of all: ${waited}`);
  console.log(`Tokens: ${input} in (${cached} cached), ${output} out. Copilot credits: ${credits}`);
});

function hasFailed(task: RunnerTask): boolean {
  return task.result?.state === "fail" || (task.type === "suite" && task.tasks.some(hasFailed));
}

/** Uses the model that a new conversation in the app would use, unless another one is named. */
async function chooseModel(wanted: string | undefined): Promise<string> {
  const { options, problems } = await agent.models();
  const ids = options.map(({ id }) => id);
  if (ids.length === 0) {
    const reasons = problems.map((problem) => explain(en, problem));
    throw new Error(
      ["No model to use. Set one up in the settings of the app.", ...reasons].join("\n"),
    );
  }
  if (!wanted) return ids[0]!;
  if (ids.includes(wanted)) return wanted;
  throw new Error(`EVAL_MODEL is ${wanted}, but the models are: ${ids.join(", ")}`);
}

/** Whether the judge lets a step pass, and why. It is the one of the app, unless a model is named */
export async function judge(step: Step, order: Order): Promise<Judgement> {
  const judging = process.env.EVAL_MODEL ?? (await agent.judge.modelFor(model));
  const { judgement, used } = await agent.judge.ask(step, order, judging, AbortSignal.timeout(60_000));
  for (const { usage } of used) total = addUsage(total, usage);
  return judgement;
}

/** What the app takes the words of a user for who was asked whether a page may be opened */
export const readAnswer = (wrote: string): Promise<string> =>
  agent.judge.readAnswer({ kind: "page", url: "https://example.com/", site: "example.com" }, wrote, { id: "answer", model }, AbortSignal.timeout(60_000));

/** What a small model changes in diagrams after the words of a user. null if it leaves that to an expert */
export async function correct(project: string, text: string, ...parts: FilePart[]): Promise<Correction | null> {
  const chat = randomUUID();
  const correction = await agent.correctDiagrams(project, { text, parts, model, chat }, AbortSignal.timeout(60_000));
  const month = localDay(new Date()).slice(0, "yyyy-mm".length);
  const used = agent.usage.read(month).filter(({ chatId }) => chatId === chat);
  for (const { model, ...usage } of used) total = addUsage(total, { ...usage, models: [model] });
  return correction;
}

export type Outcome = {
  id: string;
  reply: string;
  /** What the user was asked for */
  approvals: Approval[];
  done: boolean;
  conclusion?: string;
};

/** What experts have answered. tsukibito gets it with the next message, or without one if it goes on. */
export const answered: { results: RequestResult[]; followUp: boolean } = { results: [], followUp: false };

type Said = string | { text: string; uploads: Upload[] };

/** Starts a conversation, sends the messages in turn, and returns where it ended. */
export const talk = (expert: string | undefined, ...messages: Said[]): Promise<Outcome> =>
  talkIn(undefined, expert, ...messages);

export const addProject = (name: string, ...folders: string[]): string =>
  agent.projects.add(projectSchema.parse({ name, folders }));

/** Talks to an expert in a project. */
export async function talkIn(
  project: string | undefined,
  expert: string | undefined,
  ...messages: Said[]
): Promise<Outcome> {
  // As in the app, where tsukibito gets the open tasks with the first message.
  const chat = await agent.create(model, { expert, project, ongoing: !expert && !project });
  const approvals = answerAll(chat, onlyWriting);
  // Another conversation may have ended before it got its answers.
  answered.results = [];
  const send = async (said: Said) => {
    const { text: message, uploads } = typeof said === "string" ? { text: said } : said;
    const results = answered.results.splice(0);
    answered.followUp = false;
    const text = withReport(message, { results, open: [], changes: { changed: [], deleted: [], pinned: [] } });
    const waited = stopwatch(chat);
    await agent.send(chat.id, { text, model: chat.state.model ?? model, effort: chat.state.effort, uploads });
    while (agent.busy) await sleep(100);
    waits.push(waited());
  };
  for (const message of messages) {
    await send(message);
    while (answered.followUp) await send("");
  }

  return outcomeOf(chat, approvals);
}

/** Starts to measure how long the user waits for something to read. The result stops it. */
function stopwatch(chat: Chat): () => { shown: string; whole: string } {
  const from = performance.now();
  const passed = () => ((performance.now() - from) / 1000).toFixed(1);
  let shown = "none";
  const stop = chat.subscribe((event) => {
    const isSomething = event.type === "delta" || (event.type === "message" && ["tasks", "operations"].includes(event.message.role));
    if (isSomething && shown === "none") shown = passed();
  });
  return () => {
    stop();
    return { shown, whole: passed() };
  };
}

/** Sends one message to an expert, with a user who answers every question like this. Also returns its commands. */
export async function talkWith(
  expert: string,
  text: string,
  answer: (question: Approval) => Decision,
  project?: string,
): Promise<Outcome & { commands: string[] }> {
  const chat = await agent.create(model, { expert, project });
  const approvals = answerAll(chat, answer);
  const noted = vi.spyOn(agent.testRuns, "note");
  await agent.send(chat.id, { text, model: chat.state.model ?? model, effort: chat.state.effort });
  while (agent.busy) await sleep(100);
  const commands = noted.mock.calls.map(([, { command, exitCode }]) => `${exitCode === null ? "stopped" : `exit code ${exitCode}`}: ${command}`);
  noted.mockRestore();
  return { ...outcomeOf(chat, approvals), commands };
}

/** Adds a task of the user that nobody has asked for yet, unless `about` says so. */
export function addTask(title: string, about: Partial<TaskDraft> = {}): string {
  const nothing = { asker: "", source: "", due: null, dueTime: null, start: null, day: null, project: null };
  return tasks.add({ ...nothing, title, minutes: 60, ...about });
}

/** Has an expert do a task of the user. Also returns the message to whoever asked. */
export async function doTask(
  expert: string,
  about: Pick<TaskDraft, "title" | "asker" | "source">,
): Promise<Outcome & { message: string }> {
  const id = addTask(about.title, about);
  await agent.doTask(id, expert, false);
  const chat = (await agent.open(tasks.get(id).help!.request))!;
  const approvals = answerAll(chat, onlyWriting);
  while (agent.busy) await sleep(100);
  return { ...outcomeOf(chat, approvals), message: tasks.get(id).help?.reply ?? "" };
}

function outcomeOf(chat: Chat, approvals: Approval[]): Outcome {
  const { error, usage, messages: written } = chat.state;
  total = addUsage(total, usage);
  if (error) throw new Error(error);
  const reply = written.findLast(({ role }) => role === "assistant")?.text ?? "";
  const { done = false, conclusion } = agent.requests.get(chat.id) ?? {};
  return { id: chat.id, reply, approvals, done, conclusion };
}

/** What changes only the temporary folder */
const onlyWriting = ({ kind }: Approval): Decision => (kind === "write" || kind === "operation" ? "once" : "deny");

/** Returns the questions as they come. */
function answerAll(chat: Chat, answer: (question: Approval) => Decision): Approval[] {
  const asked: Approval[] = [];
  chat.subscribe((event) => {
    if (event.type !== "asked") return;
    asked.push(event.approval);
    chat.answer(event.approval.id, answer(event.approval));
  });
  return asked;
}
