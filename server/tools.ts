import { z } from "zod";
import type { ChatSummary, Expert, ExpertRequest } from "../shared/chat.ts";
import { isDay } from "../shared/days.ts";
import { efforts } from "../shared/effort.ts";
import { defineGraph } from "../shared/graph.ts";
import { currentStep } from "../shared/steps.ts";
import type { Task } from "../shared/tasks.ts";
import type { Agent } from "./agent.ts";
import { stepSchema } from "./appDesk.ts";
import { isIncoming, withAttached } from "./appMessages.ts";
import { attachmentTool } from "./attachmentTool.ts";
import { browserTools, webAppTools } from "./browserTools.ts";
import { conditionTools } from "./conditionTools.ts";
import type { Tool, ToolOutput } from "./engine.ts";
import { describeDraft, draftSchema, type ExpertProfile } from "./experts.ts";
import { describeGraph, downloadCsv, graphSchema } from "./graphs.ts";
import type { GraphData } from "./graphStore.ts";
import { askingTool } from "./inquiries.ts";
import { findKnowledge, readKnowledge } from "./knowledge.ts";
import { lineNoteTool } from "./lineNoteTool.ts";
import { readOpen } from "./openReading.ts";
import type { ProjectProfile } from "./projects.ts";
import { keepingTool, outsideTools, readingTool } from "./projectTools.ts";
import { commentsTool, pullRequestTools } from "./pullRequestTools.ts";
import type { Repository } from "./repositoryAddress.ts";
import { repositoryTools } from "./repositoryTools.ts";
import { reviewTools } from "./reviewTools.ts";
import type { Workspace } from "./sandbox.ts";
import { describeShown } from "./showing.ts";
import { wishSchema } from "./taskDesk.ts";
import { tool } from "./tool.ts";
import { triggerSchema } from "./triggers.ts";
import { describeWeek } from "./weekText.ts";

const MAX_FOUND = 10;
const PAGE_LENGTH = 6000;
/** How long the data of a graph is good enough to draw it again */
const REUSE_MS = 10 * 60_000;

const askSchema = z.strictObject({
  expert: z.string().optional().describe("Expert id. Leave it out if none fits, to do the work yourself in the background"),
  title: z.string().min(1).describe("Short topic. When continuing a request, its title"),
  message: z
    .string()
    .min(1)
    .describe("What to do. The expert can't see this conversation, so include all the background"),
  request: z.string().optional().describe("Id of the earlier request, to continue it"),
  files: z
    .array(z.string())
    .optional()
    .describe("Attached files that it needs. Default: those of this message"),
  model: z.string().optional().describe("Only if the user names one"),
  effort: z
    .enum(efforts)
    .optional()
    .describe("Only if the user names one, or the task needs less or more thought than usual"),
  follow_up: z
    .boolean()
    .optional()
    .describe("Have the answers sent to you once all of this reply are there, for a next step or to combine them"),
});

/** Outside of projects, where tsukibito can have work done in any of them */
const askAnywhereSchema = askSchema.extend({
  project: z.string().optional().describe("Id of the project that the work belongs to"),
});

/** For whoever is in charge of a request, who always gets the answers */
const askOthersSchema = askSchema.omit({ follow_up: true }).extend({
  expert: z.string().describe("Expert id"),
  title: z.string().min(1).describe("The part, in a few words. When continuing a request, its title"),
});

/** For a request that the user has begun from another one */
const apartSchema = askSchema.omit({ follow_up: true, request: true }).extend({
  expert: z.string().optional().describe("Expert id. Default: you. Empty if none fits"),
  title: z.string().min(1).describe("Short topic"),
  message: askSchema.shape.message.describe("What to do. This conversation can't be seen there, so include all the background"),
});

const stepsSchema = z.strictObject({
  steps: z
    .array(z.string().min(1))
    .min(2)
    .max(7)
    .optional()
    .describe("All of them, a few words each, in the user's language. Only when they are new or have changed"),
  done: z.int().min(0).describe("How many are done"),
});

/** What a conversation with tsukibito has in addition where it belongs to a project */
export function projectTools(agent: Agent, project: ProjectProfile): Tool[] {
  return [keepingTool(agent, project, { expert: null }), readingTool(agent, project)];
}

/** Tools of tsukibito in a conversation. `hasCode` says whether anybody can change the code of a repository. */
export function managerTools(agent: Agent, hasCode: boolean, project?: ProjectProfile): Tool[] {
  return [
    tool(
      "ask_expert",
      "Ask an expert to do some work. Each request is a separate conversation that goes on in the background",
      project ? askSchema : askAnywhereSchema,
      (request, { chatId, callId }) => agent.askExpert(request, { chatId, callId }),
    ),
    tool(
      "stop_request",
      "Stop an expert that works on a request, or take back a request that waits in line",
      z.strictObject({ id: z.string() }),
      async ({ id }) => {
        await agent.stopRequest(agent.requests.idOf(id));
        return "Stopped";
      },
      true,
    ),
    tool(
      "save_expert",
      "Create the folder of a new expert. The user reviews the content and it is saved only if they agree",
      draftSchema,
      async (draft, { chatId }) => {
        agent.experts.check(draft);
        const content = describeDraft(draft);
        const allowed = await agent.confirm(chatId, { kind: "expert", name: draft.name, content });
        if (!allowed) return "The user declined. Ask what to change";
        await agent.experts.add(draft);
        return `Created. You can ask "${draft.id}" with ask_expert`;
      },
      true,
    ),
    tool(
      "save_trigger",
      "Let an expert start by itself at a set time or when files such as the results of a batch are complete. The user reviews it, and can change it later",
      triggerSchema.extend({
        replaces: z.string().optional().describe("Id of the automatic work to change, from list_triggers of operate_app"),
      }),
      async ({ replaces, ...trigger }, { chatId }) => {
        const { name } = agent.experts.get(trigger.expert);
        const old = replaces === undefined ? undefined : agent.appDesk.findWork(replaces, project?.id);
        if (!(await agent.confirm(chatId, { kind: "trigger", trigger, name, replaces: old?.title }))) {
          return "The user declined. Ask what to change";
        }
        await agent.triggers.save({ ...trigger, project: old ? old.project : project?.id }, old?.enabled ?? true, old?.id);
        return old ? `Changed. It is ${old.enabled ? "on" : "off"}` : "Switched on. It works while the app is running";
      },
      true,
    ),
    ...(hasCode ? [commentsTool(agent)] : []),
    askingTool(agent),
    attachmentTool(agent),
    taskTool(agent, project),
    operatingTool(agent),
    showingTool(agent),
    ...knowledgeTools(agent),
    ...(project ? projectTools(agent, project) : outsideTools(agent, { expert: null })),
    graphTool(agent),
    ...browserTools(agent),
    ...pastTools(agent, project),
  ];
}

/** Lets tsukibito manage what the user has to do. The user isn't asked, because they can undo it. */
function taskTool({ desk }: Agent, project?: ProjectProfile): Tool {
  return tool(
    "manage_tasks",
    "See the user's open tasks, meetings and plan, or change tasks",
    z.strictObject({ changes: z.array(wishSchema).optional().describe("None to look") }),
    async ({ changes = [] }) => {
      if (changes.length === 0) return desk.look();
      const { text, edits } = await desk.change(changes, project?.id ?? null);
      // The log lets ToolEvents show it in the conversation.
      return { text, log: JSON.stringify(edits) };
    },
  );
}

const OFFER = `Offer the user a change of the app that your work needs. They agree on a card, and then you go on with it.
add_to_project adds a repository or a folder, given as value, to this project. Outside of projects, list_projects has them, and more moves this request into one: "PUT /api/chats/this/project" with {"project": "ID"}`;

/**
 * Lets tsukibito change the app for the user, who can undo that or is asked first. Whoever works on a
 * request can only offer it.
 */
function operatingTool(agent: Agent, isOffer = false): Tool {
  return tool(
    "operate_app",
    isOffer ? OFFER : "Change the app as the user says, in their words. They can undo it or are asked first",
    z.strictObject({ steps: z.array(stepSchema).min(1) }),
    async ({ steps }, { chatId }) => {
      const { text, edits, actions } = await agent.operate(chatId, steps);
      return edits.length + actions.length > 0 ? { text, log: JSON.stringify({ appEdits: edits, appActions: actions }) } : text;
    },
    isOffer,
  );
}

/** Lets tsukibito show the user something of the app, without leaving the conversation. It changes nothing. */
function showingTool(agent: Agent): Tool {
  return tool(
    "show_beside",
    "Open something of the app beside the conversation: a file, request, task, note of an expert, or page",
    z.strictObject({
      what: z
        .string()
        .min(1)
        .describe(
          "Id, words from its name or content, or a link such as #usage, #tasks/calendar, #day/YYYY-MM-DD (meetings and plan), #week/YYYY-MM-DD (what came of it), #requests or #project/ID/files",
        ),
      asked: z.boolean().describe("Whether the user wants to see it. If not, they get a card that opens it"),
    }),
    async (wish, { chatId }) => {
      const shown = await agent.show(chatId, wish);
      return { text: describeShown(shown), log: JSON.stringify(shown) };
    },
  );
}

/** Tools to look into what the experts know */
function knowledgeTools(agent: Agent): Tool[] {
  const { experts } = agent;
  return [
    tool(
      "find_knowledge",
      "Search what all experts wrote down. Returns the files that contain the most of the words",
      z.strictObject({ words: z.string().min(1).describe("Separated by spaces") }),
      async ({ words }) => {
        const found = await findKnowledge(experts, words);
        return found.length > 0 ? JSON.stringify(found) : "Nothing found";
      },
    ),
    tool(
      "read_knowledge",
      "Read a file from find_knowledge, or one that such a file links to",
      z.strictObject({ expert: z.string(), file: z.string() }),
      async ({ expert, file }, { chatId }) => {
        const text = await readKnowledge(experts, expert, file);
        agent.noteUse(chatId, expert, file);
        return text;
      },
    ),
  ];
}

type RequestPlace = {
  /** Not set if tsukibito does it itself */
  expert?: ExpertProfile;
  /** Whose code it may change here */
  repositories: Repository[];
  /** The folder with their copies, if there are any, and its name */
  workspace?: Workspace & { id: string };
  project?: ProjectProfile;
  /** The task of the user that the request is about */
  task?: Task;
  /** The experts that it can ask for a part of the work */
  others: Expert[];
  /** Set if it helps with the request of someone else, who has this name */
  asker?: string;
};

/** Tools of the review agent. It gets none that could take what others have written elsewhere. */
export function reviewerTools(agent: Agent): Tool[] {
  return [...reviewTools(agent), attachmentTool(agent), ...knowledgeTools(agent)];
}

/** Tools of whoever works on a request */
export function requestTools(
  agent: Agent,
  { expert, repositories, workspace, project, task, others, asker }: RequestPlace,
): Tool[] {
  const { id = null, directory = project?.directory } = expert ?? {};
  const result = z.strictObject({
    conclusion: z.string().min(1).describe("One line, in the user's language"),
    reply: z
      .string()
      .optional()
      .describe(`The whole message to ${task?.asker}. Leave it out if it hasn't changed`),
  });
  return [
    tool(
      "show_steps",
      "Show the user the steps of the current request and how far you are",
      stepsSchema,
      ({ steps, done }, { chatId }) => {
        agent.showSteps(chatId, done, steps);
        return withSteps(agent, chatId, "Shown");
      },
    ),
    tool(
      "finish_request",
      "Mark the current request as done and leave a conclusion for the list of requests",
      task?.asker ? result : (result.omit({ reply: true }) as typeof result),
      async ({ conclusion, reply }, { chatId }) => {
        await agent.checkDone(chatId);
        agent.finishRequest(chatId, conclusion, reply);
        return withSteps(agent, chatId, "Marked as done");
      },
    ),
    attachmentTool(agent),
    // Only whoever is in charge asks the user to decide something, or begins something else for them.
    ...(asker === undefined ? [askingTool(agent), apartTool(agent, id)] : []),
    ...(others.length > 0
      ? [
          tool(
            "ask_expert",
            "Ask another expert for a part of the current request",
            askOthersSchema,
            (request, { chatId, callId }) => agent.askExpert(request, { chatId, callId }),
          ),
        ]
      : []),
    ...(workspace
      ? [
          ...conditionTools(agent, id, others.map((other) => other.id), asker === undefined),
          lineNoteTool(agent),
          ...repositoryTools(agent, repositories, workspace.id),
          ...webAppTools(agent, repositories, workspace),
          ...pullRequestTools(agent),
        ]
      : []),
    // An expert knows where its own knowledge is.
    ...(expert ? [] : knowledgeTools(agent)),
    ...(project
      ? [keepingTool(agent, project, { expert: id, directory }), readingTool(agent, project, true)]
      : outsideTools(agent, { expert: id, directory })),
    graphTool(agent),
    ...browserTools(agent),
    ...pastTools(agent, project, id),
    operatingTool(agent, true),
  ];
}

/** Lets the user begin something else from a request. `self` is the expert who works on it, or null for tsukibito. */
function apartTool(agent: Agent, self: string | null): Tool {
  return tool(
    "start_request",
    "Begin another request that stands on its own, if the user wants one. Its answer goes to them, and to you with the next message",
    apartSchema,
    ({ expert = self ?? "", ...request }, { chatId, callId }) =>
      agent.askExpert({ ...request, expert: expert || undefined, apart: true }, { chatId, callId }),
    true,
  );
}

/** The log lets ToolEvents show in the conversation how far the work is. */
function withSteps(agent: Agent, chatId: string, text: string): ToolOutput {
  const steps = agent.requests.get(chatId)?.steps;
  return steps ? { text, log: JSON.stringify(steps) } : text;
}

type KnownData = GraphData & { id: string };

function graphTool(agent: Agent): Tool {
  /** What was read lately, by address, so that it can be drawn differently without reading it again */
  const known = new Map<string, KnownData>();

  /** Returns null if the user declines. */
  async function load(url: string, chatId: string, signal?: AbortSignal): Promise<KnownData | null> {
    const before = known.get(url);
    if (before && Date.now() - Date.parse(before.readAt!) < REUSE_MS) return before;

    const allow = ({ href, hostname }: URL) =>
      agent.confirm(chatId, { kind: "page", url: href, site: hostname });
    const csv = await downloadCsv(url, allow, signal);
    if (csv === null) return null;
    const data = { csv, readAt: new Date().toISOString() };
    const saved = { ...data, id: agent.graphs.save(chatId, data) };
    known.set(url, saved);
    return saved;
  }

  return tool(
    "draw_graph",
    "Show the user a line chart. Pass the address of the data, not the numbers: the app reads it and returns a summary. Daily exchange rates: https://api.frankfurter.dev/v2/rates?from=2025-01-31&base=USD&quotes=JPY",
    graphSchema,
    async ({ title: _, extremes: __, url, csv, ...options }, { chatId, signal }) => {
      let data: KnownData | null;
      if (url) data = await load(url, chatId, signal);
      else if (csv) data = { csv, id: agent.graphs.save(chatId, { csv }) };
      else return "Failed: Give either url or csv";
      if (!data) return "The user declined to open the address";

      const definition = await defineGraph({ ...options, csv: data.csv });
      // The log lets ToolEvents find the data again.
      return { text: describeGraph(definition, data.readAt), log: data.id };
    },
  );
}

/** Those that aren't merged or closed. `newComments` have not reached the expert yet. */
function describePullRequests({ pullRequests = [], onComments }: Partial<ExpertRequest> = {}) {
  const open = pullRequests.filter(({ state }) => state === "open");
  if (open.length === 0) return undefined;
  return {
    open: open.map(({ url, checks, approved, comments, conflicts }) => ({
      ...{ url, checks: checks ?? undefined, approved: approved || undefined },
      ...{ newComments: comments, conflicts: conflicts || undefined },
    })),
    beginsOnComments: onComments !== undefined,
  };
}

const lookupSchema = z.strictObject({
  words: z.string().describe("Words that must all appear, separated by spaces. Empty for the latest"),
  week: z
    .string()
    .optional()
    .describe("Any day of a week, YYYY-MM-DD: what ended in it or was left, with tasks and automatic work"),
});

/** What came of a week. In a project, only there */
async function lookAtWeek(agent: Agent, project: ProjectProfile | undefined, { words, week: day }: { words: string; week: string }): Promise<string> {
  if (!isDay(day)) throw new Error("`week` has to be a day such as 2027-01-25");
  const { ended, left, automatic, ...week } = await agent.week(day);
  const isHere = (one: { project?: string }) => !project || one.project === project.id;
  const here = { ...week, ended: ended.filter(isHere), left: left.filter(isHere), automatic: automatic.filter(isHere) };
  return describeWeek(here, { words, projects: new Map(agent.projects.list().map(({ id, name }) => [id, name])) });
}

/**
 * Tools to look into past requests. An expert sees only its own, and tsukibito also sees what the
 * user discussed with it without any expert.
 */
function pastTools(agent: Agent, project?: ProjectProfile, expert: string | null = null): Tool[] {
  const order = project ? "those of this project first" : "newest first";
  return [
    tool(
      "find_requests",
      expert
        ? `Find past requests to you and their conclusions, ${order}`
        : `Find past conversations, ${order}. Those with experts have a conclusion`,
      // Tasks and the work of others are none of its business.
      expert ? (lookupSchema.omit({ week: true }) as typeof lookupSchema) : lookupSchema,
      async ({ words, week }, { chatId }) => {
        if (week) return lookAtWeek(agent, project, { words, week });
        const chats = await agent.chats(words);
        const names = new Map(agent.projects.list().map(({ id, name }) => [id, name]));
        const isNear = (chat: ChatSummary) => project !== undefined && chat.project === project.id;
        const found = chats
          .filter(({ id }) => id !== chatId)
          .filter(({ request }) => !expert || request?.expert === expert)
          .sort((a, b) => Number(isNear(b)) - Number(isNear(a)))
          .slice(0, MAX_FOUND)
          .map(({ id, title, project, updatedAt, excerpt, request }) => {
            const { expert, state, steps, conclusion, verified: counted } = request ?? {};
            const place = project && names.get(project);
            const step = state !== "done" && steps ? currentStep(steps) : undefined;
            const verified = counted && `${counted.count} of ${counted.all} conditions`;
            const pullRequests = describePullRequests(request);
            return { id, expert, title, project: place, updatedAt, state, step, verified, conclusion, pullRequests, excerpt };
          });
        return found.length > 0 ? JSON.stringify(found) : "Nothing found";
      },
    ),
    tool(
      "read_request",
      "Read a conversation from find_requests, for when its conclusion is not enough",
      z.strictObject({
        id: expert ? z.string() : z.string().describe('Or "at" of <open-beside>'),
        page: z.int().min(1).max(999).optional().describe("1 is the end. The higher, the further back"),
      }),
      async ({ id: given, page = 1 }, call) => {
        const { chatId } = call;
        const open = !expert && given.startsWith("#") && (await readOpen(agent, given, { project: project?.id, page }, call));
        if (open) return open;
        const id = agent.requests.idOf(given.replace(/^#/, ""));
        const isOwn = agent.requests.get(id)?.expert === expert || agent.requests.threadOf(id) === chatId;
        if (expert && !isOwn) throw new Error("No such request");
        const messages = await agent.history.read(id);
        const text = messages
          .filter(({ role }) => role !== "steps" && role !== "conditions")
          .map((message) => {
            const said = withAttached(message.text, agent.takeFiles(chatId, id, message.files ?? []));
            return `[${isIncoming(message) ? "request" : "reply"}]\n${said}`;
          })
          .join("\n\n");
        const pages = Math.max(1, Math.ceil(text.length / PAGE_LENGTH));
        if (page > pages) throw new Error(`There are only ${pages} pages`);
        // The conclusion is at the end, so count from there.
        const end = text.length - (page - 1) * PAGE_LENGTH;
        const part = text.slice(Math.max(0, end - PAGE_LENGTH), end).toWellFormed();
        return pages > 1 ? `(page ${page} of ${pages}, from the end)\n${part}` : part;
      },
    ),
  ];
}
