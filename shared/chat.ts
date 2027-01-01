// The state of a conversation and how it changes, shared by the server and the UI.
import type { Brief } from "./brief.ts";
import type { ConditionList, Verification } from "./conditions.ts";
import type { Effort } from "./effort.ts";
import type { Graph } from "./graph.ts";
import type { AddedPart, Inquiry, Quote, Reply } from "./inquiries.ts";
import type { LineNote } from "./lineNotes.ts";
import type { JudgedHere, StoppedStep, Target } from "./permissions.ts";
import type { ReplyNotes } from "./notes.ts";
import type { AppAction, AppEdit } from "./operations.ts";
import type { Problem } from "./problems.ts";
import type { SavedFile } from "./projects.ts";
import type { OnComments, PullRequest } from "./pullRequests.ts";
import type { Check, ReviewStanding } from "./reviews.ts";
import type { Shown } from "./shown.ts";
import { goesOnWith, type Steps } from "./steps.ts";
import type { TaskEdit } from "./tasks.ts";
import type { TriggerDraft } from "./triggers.ts";

export type Message = {
  id: string;
  /**
   * "request" means tsukibito asked an expert, "graph" that the agent drew something, "change" that
   * an expert published a change to a repository, "access" that the sandbox was opened for commands,
   * "webApp" that an expert has started the web app of a repository, "site" that the agent has opened a
   * site in the browser, "trials" what an expert has tried in its web app, "file" that someone saved a result
   * in the project, "steps" that an expert has named those of its work, and "conditions" what has to hold
   * before it counts as done, which is in the state under the same id. `text` is then the title, if there is
   * one, or names the web app or the site. The app itself sends "report", which has only
   * `results`, "resume", which has the agent go on with a reply that was cut off, and "feedback", which has
   * an expert go on with what checks and people say about its pull requests. "handover" is where the user
   * has put someone else in charge. "tasks" is where tsukibito changed tasks of the user, as `edits` says,
   * and "operations" where it changed the app, as `appEdits` and `appActions` say. "shown" is where it showed
   * something of the app beside the conversation.
   * "part" is where another part of the ongoing conversation begins. `text` is then the day, or empty if
   * only the topic is another one.
   * "brief" is what tsukibito tells at the beginning of the day. The app puts it together without a model.
   */
  role: "user" | "assistant" | "request" | "graph" | "change" | "access" | "webApp" | "site" | "trials" | "file" | "steps" | "conditions" | "report" | "resume" | "feedback" | "handover" | "tasks" | "operations" | "shown" | "part" | "brief";
  text: string;
  /** Who was in charge of the thread when it was written, if someone else is now, and the request to them */
  by?: { expert: string | null; request: string };
  handover?: Handover;
  /** Whether the expert has begun with feedback by itself, or goes on ("resume") because the app was changed for it */
  automatic?: boolean;
  /** What a message of the user replies to */
  quote?: Quote;
  parts?: AddedPart[];
  /** Names of the attached files */
  files?: string[];
  /** Set when the message continues an earlier request to an expert */
  requestId?: string;
  /** What an expert was asked to do. `text` is only its title */
  order?: string;
  /** What came out of requests to experts since the message before */
  results?: RequestResult[];
  graph?: Graph;
  change?: PublishedChange;
  access?: OpenedAccess;
  saved?: SavedFile;
  /** With how many are done by now, or were when others took their place */
  steps?: Steps;
  trials?: Trial[];
  edits?: TaskEdit[];
  appEdits?: AppEdit[];
  appActions?: AppAction[];
  shown?: Shown;
  brief?: Brief;
};

/** Something that an expert has tried on a page of its web app */
export type Trial = {
  what: string;
  /** Whether it works in the end */
  works: boolean;
  /** The page at that moment, by its address below /api/pictures */
  picture: string;
  /** What was wrong at first, or still is */
  problem?: { text: string; picture?: string };
};

/** Who was in charge of a thread before and after, by the id of the expert. null for tsukibito */
export type Handover = { from: string | null; to: string | null };

/** What an expert has answered to tsukibito */
export type RequestResult = {
  /** Of the request */
  id: string;
  title: string;
  /** "waiting" if the expert needs an answer to go on */
  state: "done" | "waiting" | "failed";
  /** The answer of the expert. Empty if it has failed */
  text: string;
  /** Names the whole answer, where `text` is only what tsukibito has got of it */
  kept?: string;
  /** The results that the request has saved in the project so far */
  files?: SavedFile[];
  /** Why it has failed */
  problem?: Problem;
  /** What the user has said to the expert before that, in the conversation of tsukibito */
  replies?: Reply[];
  /** Which reply of the expert it is, for what the app knows about that. See `ReplyKey` */
  reply?: number;
  /** Until tsukibito has it: where it stands among what is new, in ISO 8601 */
  at?: string;
};

export type PublishedChange = {
  repository: string;
  branch: string;
  /** The pull request, or where to open it. null if that isn't known */
  url: string | null;
  /** Whether the pull request exists */
  opened: boolean;
  /** Set if the user wasn't asked, because they have allowed that for good. What they would have seen */
  unasked?: { structure: string; checks: Check[]; conflicts: string[]; /** Missing in older conversations */ verification?: Verification };
};

/** What commands can do from then on. `target` is as in the question, and lists folders in lines */
export type OpenedAccess = {
  /** "programs" are the folders of programs that didn't start without them. The user has allowed the others. */
  kind: "programs" | "folder" | "site" | "command";
  target: string;
};

/** An attachment on its way from the UI to the server */
export type UploadedFile = {
  name: string;
  /** Base64 */
  data: string;
};

/** Something the agent may only do if the user agrees */
export type Question =
  | { kind: "page"; url: string; site: string }
  /** To use a site in the browser beside the conversation */
  | {
      kind: "browser";
      /** With the port, if it isn't the usual one */
      site: string;
      url: string;
      /** What may change something there. Without it, it is about reading, and following links */
      does?: Deed[];
      /** Whether the user has signed in anywhere in this browser, so that the site can know them */
      signedIn?: boolean;
    }
  /** To have the user sign in there */
  | { kind: "signIn"; site: string }
  | {
      kind: "tool";
      server: string;
      tool: string;
      /** The arguments as JSON */
      input: string;
      /** Whether the server says that it changes nothing */
      readOnly: boolean;
    }
  | {
      kind: "write";
      files: string[];
      /** The new file, or the difference to the current one */
      content: string;
    }
  | {
      kind: "expert";
      name: string;
      /** Every file of the new expert */
      content: string;
    }
  | {
      kind: "trigger";
      trigger: TriggerDraft;
      /** Name of the expert */
      name: string;
      /** The title of the work that it takes the place of */
      replaces?: string;
    }
  /** To change the app for the user, where that needs more than a way to undo it */
  | { kind: "operation"; edits: AppEdit[]; actions: AppAction[] }
  /** To download it and work with it */
  | { kind: "repository"; address: string }
  /** To begin with what is new on the pull requests of a request without being asked */
  | {
      kind: "comments";
      /** Of the expert. null for tsukibito */
      name: string | null;
      /** Of the request. Not set if the user has started it directly */
      title?: string;
      /** How many tokens all such work may use per day */
      tokensPerDay: number;
      /** Whether the user is asked before a change is published */
      asksBefore: boolean;
    }
  /** To run it with all the rights of the user */
  | ({
      kind: "command";
      command: string;
      /** The same without the way to the copy of `repository`, so that it holds for every copy */
      inCopy?: string;
    } & InRepository)
  /** To let the expert and its commands in the sandbox read it. It can be a file, too */
  | ({
      kind: "folder";
      path: string;
      isFile: boolean;
      /** The latest ones, newest last */
      commands: string[];
    } & InRepository)
  /** To let the commands in the sandbox connect to it */
  | ({
      kind: "network";
      site: string;
      /** The latest ones, newest last. One of them wants to connect */
      commands: string[];
    } & InRepository)
  /** To have reviews look at something from now on */
  | {
      kind: "standard";
      /** Of the standard */
      name: string;
      /** The addresses that it is for. null stands for all */
      repositories: string[] | null;
      item: string;
      /** The rule of a linter that could check it instead */
      linter: string | null;
    }
  /** To publish a change to a repository */
  | {
      kind: "change";
      /** Its name */
      repository: string;
      /** The server and the path, whatever the address looks like */
      place: string;
      title: string;
      description: string;
      branch: string;
      /** The branch that it is meant for */
      base: string;
      /** Whether it adds to what was published before */
      again: boolean;
      /** Whether it also takes in what others have on `base` by now. `files` is then all that the pull request changes */
      takesIn: boolean;
      /** The files in which the expert has resolved conflicts for it */
      conflicts: string[];
      /** Markdown. What the change does to the architecture */
      structure: string;
      /** The answers to the standards for the repository */
      checks: Check[];
      verification: Verification;
      /** Markdown. What the description of the pull request gets about it. Not set if there are no conditions */
      listed?: string;
      files: FileChange[];
    };

/** About a question that the sandbox gives rise to */
type InRepository = {
  /** The one that the expert works on, for which the user can allow it for good. Not set if that isn't clear */
  repository?: { name: string; place: string };
  /** Why the expert needs it, in its own words, if it has asked for it */
  said?: string;
};

/** What changes in a file */
export type FileChange = {
  path: string;
  /** Its path before, if it has moved or has another name */
  from?: string;
  state: "added" | "changed" | "deleted";
  /** Lines */
  added: number;
  removed: number;
  /** Stands for what the file holds now, and for its rights */
  version: string;
  /** The hashes to get its texts with, null where the file doesn't exist. null for a file that isn't text */
  texts: ChangedText | null;
  /** The difference with its marks at the start of the lines. null if it is too long to show */
  content: string | null;
};

/** A file that is different in a copy */
export type ChangedFile = Omit<FileChange, "content"> & {
  /** How many changes there are in it. Lines that follow each other count as one */
  count: number;
  /** The numbers without what differs only in spaces, tabs or line ends. Not set if there is no such change */
  withoutSpaces?: Pick<FileChange, "added" | "removed"> & { count: number };
};

/** A file before and after its change. null where it doesn't exist */
export type ChangedText = { before: string | null; after: string | null };

/** The texts, and where Git says that they differ */
export type Compared = ChangedText & {
  /** As in a patch, but each line has only its mark. null if one of the texts doesn't exist */
  hunks: string | null;
};

/** The copy of a repository in which something is different. `repository` is its name */
export type ChangedCopy = { repository: string; files: ChangedFile[] };

/** A question that is waiting for the user */
export type Approval = Question & {
  id: string;
  /** Why the judge has left it to the user. null if it gave no answer, and not set if it wasn't asked */
  doubt?: string | null;
  /** Whether the user wants to be asked each time, so that they can only allow it once */
  eachTime?: boolean;
  /** The sites of the same owner that the user can allow for good together with this one, such as "*.example.com" */
  below?: string;
  /** Whether a command may do what can't be undone, so that it isn't allowed for good */
  isFinal?: boolean;
};

/** Allow once, for the rest of the conversation or for good, by itself or with all of `below`, or deny */
export const approvalDecisions = ["once", "session", "always", "below", "deny"] as const;
export type Decision = (typeof approvalDecisions)[number];

/** The tool being run. `server` is set for tools of an MCP server */
export type Activity = {
  tool: string;
  server?: string;
  /** The path of the file, if the tool writes a single one */
  file?: string;
};

/** Traffic with the model */
export type Usage = {
  /** Tokens sent. What was sent before counts again every time */
  input: number;
  /** The part of `input` that was charged at the cached rate */
  cached: number;
  output: number;
  /** GitHub Copilot AI credits, as far as it has reported them. Always 0 for others */
  credits: number;
  /** For how many replies and summaries, at least, Copilot has reported no credits */
  unreported?: number;
  /** What Claude cost in US dollars, as its SDK estimates it from the prices of the API */
  dollars?: number;
  /** Ids of the models that replied. With "auto", this shows what Copilot chose */
  models: string[];
};

/** The browser beside a conversation */
export type BrowserView = {
  tabs: BrowserTab[];
  /** The one that the user sees, by its id */
  front: string;
  /** The one in which the agent works during a reply. null while it hasn't used any */
  at: string | null;
  /** What the agent is doing there */
  step: BrowserStep | null;
  /** Whether the user has taken the page over, and the agent waits for it */
  taken: boolean;
};

/** A page, or the web app that an expert tries */
export type BrowserTab = {
  id: string;
  /** Names the page for the desktop app, which draws it. null once the server of the web app has ended */
  page: string | null;
  /** The repository that the web app is from. null for the page of a site */
  webApp: string | null;
  /** The server of the web app, such as "http://localhost:5173" */
  server: string | null;
  /** The whole address of what is open, or about to be. "" for nothing */
  url: string;
  title: string;
  /** Why it didn't open, as Chrome calls it, such as "ERR_NAME_NOT_RESOLVED" */
  problem: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  /** How wide the page is. null for as wide as its place */
  width: number | null;
};

/** What the user does with it. `tab` is an id, and null opens an address in a new tab */
export type BrowserWish =
  | { do: "give" }
  | { do: "take" | "show" | "close" | "back" | "forward" | "reload" | "start" | "stop"; tab: string }
  | { do: "open"; tab: string | null; address: string }
  | { do: "width"; tab: string; width: number | null };

/** `on` is the text or the name of what it is about, or what is typed, if there is any */
export type BrowserStep = { kind: (typeof browserSteps)[number]; on: string };

export const browserSteps = ["start", "look", "open", "press", "type", "key", "wait", "width", "signin"] as const;

/** What an agent wants to do on the page of a site, and with what: the name of a button or a field, or a key */
export type Deed = { kind: "press" | "type" | "key"; on: string; text?: string };

export type ChatState = {
  /** What was said in the thread until whoever is in charge now took over */
  before: Message[];
  messages: Message[];
  /** Messages that wait until the reply in progress is complete, or until an expert can begin */
  queue: Message[];
  usage: Usage;
  model: string | null;
  /** How much the model thinks. null for its own default */
  effort: Effort | null;
  /** Whether a reply is in progress */
  running: boolean;
  approvals: Approval[];
  activity: Activity | null;
  /** MCP servers that are not connected, and why */
  brokenServers: Record<string, Problem>;
  /** Why the last message failed */
  error: string | null;
  /** How many secrets the app has kept from the model or from others */
  kept: number;
  /** What the judge has decided in it */
  judged: JudgedHere;
  /** What has to hold before the work of a request counts as done, also of work that is over */
  conditions: ConditionList[];
  /** What the user has said about lines of its changes, until they put it away */
  lineNotes: LineNote[];
  /** null if nothing is open there */
  browser: BrowserView | null;
  /**
   * What is different in its copies of repositories from what was published last. Up to date while someone
   * looks. null until the app has compared them
   */
  changes: ChangedCopy[] | null;
  /** When the reply goes on that a usage limit or an outage has broken off (ISO 8601) */
  resumesAt: string | null;
  /** Why the model couldn't be reached. null if that isn't what the reply waits for */
  outage: string | null;
};

export type ChatEvent =
  | { type: "snapshot"; state: ChatState }
  | { type: "model"; model: string; effort: Effort | null }
  | { type: "started" }
  | { type: "delta"; id: string; text: string }
  | { type: "message"; message: Message }
  | { type: "steps"; id: string; steps: Steps }
  | { type: "queue"; messages: Message[]; resumesAt: string | null; outage: string | null }
  | { type: "asked"; approval: Approval }
  | { type: "answered"; id: string }
  /** `wrote` is set at the end of a tool that can have changed files */
  | { type: "activity"; activity: Activity | null; wrote?: boolean }
  | { type: "server"; name: string; problem: Problem | null }
  /** `plan` means that a Claude plan covers it, so that nothing is charged for it */
  | { type: "used"; usage: Usage; plan?: boolean }
  /** `outage` means that the model couldn't be reached or its service failed, so that it can work later */
  | { type: "failed"; error: string; limit?: UsageLimit; outage?: true }
  | { type: "kept"; count: number }
  | { type: "judged"; judged: JudgedHere }
  | { type: "conditions"; conditions: ConditionList[] }
  | { type: "lineNotes"; lineNotes: LineNote[] }
  | { type: "browser"; browser: BrowserView | null }
  | { type: "changes"; changes: ChangedCopy[] }
  | { type: "finished" };

/** Why a provider refuses a request that it would answer later */
export type UsageLimit = {
  /** When it is over (ISO 8601), if the provider says so */
  until?: string;
};

/** null for what the settings or the conversation that asks say */
export type ModelChoice = { model: string | null; effort: Effort | null };

/** A folder that an expert needs besides its own */
export type ExpertFolder = {
  /** As its EXPERT.md calls it: a name, or a path that is the same for everybody */
  name: string;
  /** Where it is on this computer. null until the user has said so. Then the expert can't read it */
  path: string | null;
  /** Where it could be */
  suggestion: string | null;
};

export type Expert = {
  /** The name of the folder */
  id: string;
  name: string;
  description: string;
  /** Both in other languages, by their codes, such as "ja" */
  translations: Record<string, { name: string; description: string }>;
  /** Whether it comes from the repository that several people use */
  shared: boolean;
  /** One of the `FACES`, chosen when the expert was first seen */
  face: number;
  /** What counts: the user's own choice, or else the recommendation */
  usual: ModelChoice;
  /** From its EXPERT.md, for everybody who uses it */
  recommended: ModelChoice;
  /** From the settings of this user */
  chosen: ModelChoice;
  /** Whether the user keeps it out of their personal repository */
  onlyHere: boolean;
  folders: ExpertFolder[];
  /** The sites and MCP servers that its EXPERT.md names */
  uses: Target[];
  /** Why the expert can't be used */
  problem: Problem | null;
};

/**
 * The conversation, and the tool call in it, that a request came from. Whoever was in charge of a
 * thread helps with it later without such a call.
 */
export type RequestOrigin = { chatId: string; callId?: string };

/** One piece of work for an expert. Each request is a conversation of its own */
export type ExpertRequest = {
  /** Expert id. null if tsukibito does it itself */
  expert: string | null;
  /** "queued" until the expert can begin, "waiting" for the user */
  state: "queued" | "working" | "waiting" | "done";
  /** One line left by the expert */
  conclusion?: string;
  askedBy?: RequestOrigin;
  /** Set if the user had it begun in another request, but it is no part of that one */
  apart?: boolean;
  /** Set if it is a part of a thread that someone else is in charge of. The id of the request to them */
  helps?: string;
  /** Its parts, oldest first. Not set if nobody helps */
  parts?: RequestPart[];
  /** Whether only those who help are at work, or will be */
  waitsForParts?: boolean;
  /** Set if it started by itself. The id of the trigger */
  trigger?: string;
  /** Set if the review agent began by itself */
  automatic?: boolean;
  /** Why it ended early */
  problem?: Problem;
  /** Whether it ended without the user having seen it, also in the conversation that made it */
  unread?: boolean;
  /** Whether it has a result, and the user hasn't opened the request since */
  unopened?: boolean;
  /** Whether the user has put it away */
  tidied?: boolean;
  /** Whether the user has ended the last reply */
  stopped?: boolean;
  /** While it is in progress: since when, in ISO 8601 */
  since?: string;
  /** While it is in progress: what the expert is doing */
  activity?: Activity;
  /** One line of what the expert has written last */
  gist?: string;
  /** Not set if it is short, or if the expert hasn't named them */
  steps?: Steps;
  /** How many conditions there are for it to be done, and how many of them are verified. Not set if there are none */
  verified?: { count: number; all: number };
  /** Those that the expert has opened */
  pullRequests: PullRequest[];
  /** Set if the expert begins by itself with what is new on them */
  onComments?: OnComments;
  /** Whether the user is asked before the expert adds something to them */
  asksBefore: boolean;
  /** Set if it is a review of a pull request, which the review agent does */
  review?: ReviewStanding;
  /** Included so the user can also answer from the conversation that made the request */
  approvals: Approval[];
  /** What the judge has stopped in the last reply. Not set while the expert is at work */
  stoppedSteps?: StoppedStep[];
  /** What the user has said to the expert in a conversation of tsukibito, until it has answered */
  replies?: PendingReplies;
};

/** What someone else does for whoever is in charge of a request. It is a request of its own */
export type RequestPart = Pick<ExpertRequest, "expert" | "approvals"> & { id: string };

export type PendingReplies = {
  /** The conversation that shows them */
  chatId: string;
  sent: Reply[];
  /** When the user has sent the first one, in ISO 8601 */
  at: string;
};

/** A part of the conversation with tsukibito that goes on from day to day */
export type TalkPart = {
  /** When it began, by the clock of this computer */
  day: string;
  /** The later ones have higher numbers. Those that are one for the user have the same */
  number: number;
  /** Whether the next message goes there. No part has it before the first message of a day */
  isCurrent: boolean;
};

/** One line in a list of conversations */
export type ChatSummary = {
  id: string;
  title: string;
  /** The time of the last message, in ISO 8601 */
  updatedAt: string;
  /** In ISO 8601 */
  startedAt: string;
  /** The text around a search hit */
  excerpt?: string;
  /** Set for conversations with an expert */
  request?: ExpertRequest;
  /** Id of the project that it belongs to */
  project?: string;
  /** What tsukibito asks in a conversation of its own. Not set if it has no question */
  questions?: Approval[];
  /** When tsukibito last ended a reply that no message of the user had begun (ISO 8601) */
  wentOn?: { at: string; problem?: Problem };
  /** When the reply goes on that a usage limit or an outage has broken off (ISO 8601) */
  resumesAt?: string;
  /** Why the model couldn't be reached, if the reply waits for that */
  outage?: string;
  /** What the user has to decide for it */
  inquiry?: Inquiry;
  /** What its replies have read and changed of the knowledge of experts. Not set if there is nothing */
  notes?: ReplyNotes[];
  /** Set if it belongs to the ongoing conversation with tsukibito */
  part?: TalkPart;
};

/** Who a model comes from */
export type Provider = "azure" | "copilot" | "claude";

export type ModelOption = {
  /** The id for the SDK. Azure OpenAI models start with "azure/", and those of Claude with "claude/" */
  id: string;
  name: string;
  provider: Provider;
  /** Empty if the effort can't be chosen */
  efforts: Effort[];
};

export type Models = {
  /** The first one is the default for new conversations */
  options: ModelOption[];
  /** Why models of a supplier are missing */
  problems: Problem[];
};

export const emptyChat: ChatState = {
  before: [],
  messages: [],
  queue: [],
  usage: { input: 0, cached: 0, output: 0, credits: 0, models: [] },
  model: null,
  effort: null,
  running: false,
  approvals: [],
  activity: null,
  brokenServers: {},
  error: null,
  kept: 0,
  judged: { passed: 0, stopped: 0, open: [] },
  conditions: [],
  lineNotes: [],
  browser: null,
  changes: null,
  resumesAt: null,
  outage: null,
};

/** Whether a message gets a reply of its own. One that was cut off and goes on is still the same. */
export function startsReply({ role }: Message): boolean {
  return role === "user" || role === "report" || role === "feedback";
}

export function applyChatEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case "snapshot":
      return event.state;
    case "model":
      return { ...state, model: event.model, effort: event.effort };
    case "started":
      return { ...state, running: true, error: null };
    case "delta": {
      const written = state.messages.findLast((m) => m.id === event.id)?.text ?? "";
      return withMessage(state, { id: event.id, role: "assistant", text: written + event.text });
    }
    case "message":
      return withMessage(state, event.message);
    case "steps":
      return withSteps(state, event);
    case "queue":
      return { ...state, queue: event.messages, resumesAt: event.resumesAt, outage: event.outage };
    case "asked":
      return { ...state, approvals: [...state.approvals, event.approval] };
    case "answered":
      return { ...state, approvals: state.approvals.filter(({ id }) => id !== event.id) };
    case "activity":
      return { ...state, activity: event.activity };
    case "server": {
      const { [event.name]: _, ...others } = state.brokenServers;
      const brokenServers = event.problem ? { ...others, [event.name]: event.problem } : others;
      return { ...state, brokenServers };
    }
    case "used":
      return { ...state, usage: addUsage(state.usage, event.usage) };
    case "failed":
      return { ...state, error: event.error };
    case "kept":
      return { ...state, kept: event.count };
    case "judged":
      return { ...state, judged: event.judged };
    case "conditions":
      return { ...state, conditions: event.conditions };
    case "lineNotes":
      return { ...state, lineNotes: event.lineNotes };
    case "browser":
      return { ...state, browser: event.browser };
    case "changes":
      return { ...state, changes: event.changes };
    case "finished":
      return { ...state, running: false, activity: null };
  }
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    cached: a.cached + b.cached,
    output: a.output + b.output,
    credits: a.credits + b.credits,
    ...((a.unreported || b.unreported) && { unreported: (a.unreported ?? 0) + (b.unreported ?? 0) }),
    ...((a.dollars || b.dollars) && { dollars: (a.dollars ?? 0) + (b.dollars ?? 0) }),
    models: [...new Set([...a.models, ...b.models])],
  };
}

/** Replaces the message with the same id, or adds it to the end. */
function withMessage(state: ChatState, message: Message): ChatState {
  const index = state.messages.findLastIndex((m) => m.id === message.id);
  const messages =
    index === -1 ? [...state.messages, message] : state.messages.with(index, message);
  return { ...state, messages };
}

/** Shows them where they were named, however far the work is by now. */
function withSteps(state: ChatState, { id, steps }: { id: string; steps: Steps }): ChatState {
  const index = state.messages.findLastIndex((message) => message.steps);
  const last = state.messages[index];
  const hasSpoken = state.messages.slice(index + 1).some(({ role }) => role === "user");
  const goesOn = last !== undefined && goesOnWith(last.steps!, steps, hasSpoken);
  return withMessage(state, goesOn ? { ...last, steps } : { id, role: "steps", text: "", steps });
}
