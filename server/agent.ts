import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { composeBrief, weekToTell, type BriefPart } from "../shared/brief.ts";
import type {
  ChangedText,
  ChatEvent,
  ChatSummary,
  Expert,
  ExpertRequest,
  FileChange,
  Message,
  ModelChoice,
  Models,
  Question,
  RequestOrigin,
  TalkPart,
} from "../shared/chat.ts";
import { localDay, mondayOf } from "../shared/days.ts";
import type { Correction, Looks } from "../shared/diagram.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import type { Checkup } from "../shared/checkups.ts";
import { standingOf, type Blocked, type EvidenceDetails, type Verification, type Way } from "../shared/conditions.ts";
import type { Improvement, ProposalAnswer } from "../shared/improvements.ts";
import type { AddedPart, Inquiry, InquiryQuestion, Quote, Reply } from "../shared/inquiries.ts";
import { isSameTarget, type AllowedKind, type Offer, type ShownJudged, type Target } from "../shared/permissions.ts";
import type { Situation } from "../shared/plan.ts";
import type { Problem } from "../shared/problems.ts";
import { nameOf, type ProjectFile, type ProjectShare, type ProjectState, type SentFile } from "../shared/projects.ts";
import type { MergeDecision, OnComments } from "../shared/pullRequests.ts";
import type { ReviewDecision } from "../shared/reviews.ts";
import { saidIn } from "../shared/said.ts";
import type { ShownSecret } from "../shared/secrets.ts";
import type { Shown } from "../shared/shown.ts";
import type { Standards as StandardsView } from "../shared/standards.ts";
import { countReplies } from "../shared/notes.ts";
import { sumUp, type Week } from "../shared/week.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import { type Consent, isPassedOn } from "../shared/yesNo.ts";
import { azureModelId, canSwitch, claudeModelId, providerOf, putFirst } from "../shared/models.ts";
import {
  type AttachedFile,
  beforeEnd,
  describeAnswers,
  describeAsked,
  describeDecision,
  describeGoAhead,
  type Handover,
  type Recall,
  isIncoming,
  shorten,
  goOnAfterChange,
  withAbout,
  withAttached,
  withFeedback,
  withReport,
} from "./appMessages.ts";
import type { AppActions } from "./appActions.ts";
import { type AppChanges, AppDesk, isPrivate, type SettingsAccess, type Step } from "./appDesk.ts";
import { type Attachment, Attachments, isShown, type ShownFile, type Upload } from "./attachments.ts";
import { READ_ATTACHMENT } from "./attachmentTool.ts";
import { Browsers } from "./browsers.ts";
import { Chat, DECLINED, type AccessAnswer, type Options as ChatOptions } from "./chat.ts";
import { ChatStore } from "./chatStore.ts";
import { Checkups, newParts } from "./checkups.ts";
import { ClaudeEngine } from "./claude/engine.ts";
import { CodeReviews, type FoundPullRequest } from "./codeReviews.ts";
import { Conditions } from "./conditions.ts";
import { sharedExperts, type Config } from "./config.ts";
import { readConsent } from "./consent.ts";
import { correctDiagrams, CORRECTING, type Wish } from "./corrections.ts";
import type { CopilotAccounts } from "./copilot/accounts.ts";
import { CopilotEngine } from "./copilot/engine.ts";
import { CopyWatch, type ComparedCopy } from "./copyWatch.ts";
import { DailyTokens } from "./dailyTokens.ts";
import { pathsOf } from "./difference.ts";
import { Dispatcher, type Ending } from "./dispatcher.ts";
import type { CommandRun, Engine, EngineHooks, Role, Session, Tool } from "./engine.ts";
import { Engines } from "./engines.ts";
import { UserError } from "./errors.ts";
import { ranFor, treesOf } from "./evidence.ts";
import { Experts, type ExpertChoices, type ExpertProfile } from "./experts.ts";
import { find } from "./finding.ts";
import { gistOf } from "./gist.ts";
import { Improvements } from "./improvements.ts";
import { Inquiries } from "./inquiries.ts";
import { readTermTexts, type TermText } from "./glossary.ts";
import { GraphStore } from "./graphStore.ts";
import { History } from "./history.ts";
import { homeFolder, type HomeFolder } from "./homeFolder.ts";
import {
  managerInstructions,
  requestInstructions,
  reviewInstructions,
  shareOf,
} from "./instructions.ts";
import { Judge, type Order } from "./judge.ts";
import { JudgedSteps } from "./judgedSteps.ts";
import { KnownWays } from "./knownWays.ts";
import { Offers } from "./offers.ts";
import { mcpServers } from "./mcp.ts";
import { findModel } from "./modelNames.ts";
import { describeWork, NAMING, readTitle } from "./naming.ts";
import { LineNotes, notesIn } from "./lineNotes.ts";
import { NoteLog } from "./noteLog.ts";
import { ReplyUsage } from "./replyUsage.ts";
import { noteAt } from "./notes.ts";
import { goTo, whereRun, type OpenCopy } from "./openCopies.ts";
import { isAutomatic, Outbox, type Outgoing } from "./outbox.ts";
import type { Action } from "./permissions.ts";
import { PermissionStore } from "./permissionStore.ts";
import { ProjectNews } from "./projectNews.ts";
import { Programs, type Failed } from "./programs.ts";
import { Projects, type ProjectProfile } from "./projects.ts";
import { PullRequestWatch } from "./pullRequestWatch.ts";
import { Repositories } from "./repositories.ts";
import { isSameOnWeb, placeOf, toRepository, webPlace, type Repository } from "./repositoryAddress.ts";
import { glanceAtProjects, glanceAtRequests } from "./requestGlance.ts";
import { goOn, Requests, type RequestRecord } from "./requests.ts";
import { lookBack } from "./week.ts";
import { whyClosed, withRepository, type Wanted } from "./reach.ts";
import { describeBrief } from "./briefText.ts";
import { Ongoing, type Told } from "./ongoing.ts";
import { ReviewRequests } from "./reviewRequests.ts";
import { openHome, without } from "./sandbox.ts";
import { Standards } from "./standards.ts";
import { SecretGuard } from "./secretGuard.ts";
import { findShown } from "./showing.ts";
import { TaskDesk } from "./taskDesk.ts";
import { TaskHelpers } from "./taskHelpers.ts";
import type { Tasks } from "./tasks.ts";
import { managerTools, projectTools, requestTools, reviewerTools } from "./tools.ts";
import { Solutions } from "./solutions.ts";
import { describeUnsolved, LESS, Unsolved } from "./stoppedCommands.ts";
import { TestRuns } from "./testRuns.ts";
import { Triggers, type TriggerStart } from "./triggers.ts";
import { UsageLog } from "./usageLog.ts";
import type { OpenView } from "./webPage.ts";

/** How long a conversation that nobody looks at stays open. It can be continued after that too. */
const UNUSED_LIMIT_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 60_000;
/** How long the user waits for the title that a model suggests */
const TITLE_TIMEOUT_MS = 30_000;
/** The user waits for it, and an expert can still do it. */
const CORRECTION_TIMEOUT_MS = 20_000;
/** Where an expert can write if the user agrees */
const KNOWLEDGE_FOLDERS = ["knowledge", "skills"];
/** Characters of answers that go to tsukibito with a message. The user has seen all of them */
const ANSWERS_LENGTH = 4000;
/** The same where tsukibito goes on because of the answers */
const NEEDED_ANSWERS_LENGTH = 12_000;
/** The name of the repository with the code of the app, wherever it is */
const OWN_REPOSITORY = "tsukibito";
/** Characters of the last day that go to tsukibito with the first message of another */
const RECALL_LENGTH = 3000;
/** How often whoever is in charge of a request can ask others until the user writes again */
const MAX_HELP = 5;
/** What stops an expert who has used enough tokens */
const LIMITS = new Set<string | undefined>(["token-limit", "task-limit", "review-limit", "comment-limit"]);

type ExpertTask = {
  /** Without one, tsukibito does it itself in the background */
  expert?: string;
  title: string;
  message: string;
  /** Can be a short id */
  request?: string;
  /** Id or words from the name. Only tsukibito outside of projects can choose it */
  project?: string;
  /** Names of attached files. Those of the current message when omitted */
  files?: string[];
  /** As the user has named it */
  model?: string;
  effort?: Effort;
  /** Whether tsukibito goes on when the answers are there */
  follow_up?: boolean;
  /** Whether it is no part of the request in which it is asked for */
  apart?: boolean;
};

type UserMessage = {
  text: string;
  /** What it replies to */
  quote?: Quote;
  parts?: AddedPart[];
  model: string;
  effort: Effort | null;
  uploads?: Upload[];
};

type AgentOptions = {
  /** Called when a new account can be used, which takes a new agent */
  onSignedIn?: () => void;
  choices: ExpertChoices;
  /** How many requests may be in progress at once */
  parallelRequests: () => number;
  permissions: () => Config["permissions"];
  tasks: Tasks;
  settings: SettingsAccess;
  /** What the screens can do. The app has it once it listens. */
  actions: () => AppActions;
  /** What the plan for the tasks is made for */
  situation: () => Promise<Situation>;
  /** What the user wants to hear at the beginning of a day */
  briefParts: () => BriefPart[];
  /** How they want diagrams to look, and what in them */
  diagrams: () => { looks: Looks; wishes: string };
  /** How much the work that begins by itself may use per day */
  tokensPerDay: { tasks: () => number; reviews: () => number; comments: () => number };
  /** The browser of the app, which it only has in a window of its own */
  openView?: OpenView;
};

/** What a message is sent with. What isn't set stays as it is */
type Changed = Pick<Outgoing, "model" | "effort">;

/** A conversation that is about to begin */
type Prepared = { chatId: string; model: string; effort: Effort | null | undefined };

/** What the user says to an expert in a conversation of tsukibito, which is `from` */
type ReplyFrom = Pick<Outgoing, "text" | "quote" | "parts" | "answers"> & Pick<UserMessage, "uploads"> & { from: string };

/** What the user allows after the judge has stopped it */
type GoAhead = {
  ids: string[];
  /** Says it in the language of the user */
  text: string;
  /** The conversation of tsukibito in which they have allowed it, if it isn't the one of the steps */
  from?: string;
};

/** What the user has decided on a card */
type InquiryAnswer = {
  /** Of the inquiry */
  id: string;
  /** One for each question, or only one about conditions */
  answers: string[];
  /** What it means for the conditions, unless the user has said it in their own words */
  way?: Way;
  /** The conversation of tsukibito that shows the card, if it isn't the one that asks */
  from?: string;
};

/** The first message of a request */
type Launch = Prepared & Pick<Outgoing, "text" | "maxTokens" | "byHand"> & Pick<UserMessage, "uploads">;

/** Where a new conversation belongs: to an expert, to a project, to the ongoing one with tsukibito, or nowhere */
type Belonging = { expert?: string; project?: string; ongoing?: boolean };

/** What a conversation is opened with. `files` are those of its project */
type Opening = { role: Role; files: ProjectFile[] } & Pick<
  ChatOptions,
  "access" | "basis" | "programs" | "opened" | "copies"
>;

/** Creates and opens conversations with tsukibito and the experts. */
export class Agent {
  readonly history: History;
  readonly experts: Experts;
  readonly projects: Projects;
  readonly requests: Requests;
  readonly inquiries: Inquiries;
  readonly graphs: GraphStore;
  /** What web apps looked like when experts tried them */
  readonly pictures: ChatStore<{ png: string }>;
  /** What shows whether the conditions of a request hold. See `Evidence` */
  readonly evidence: ChatStore<EvidenceDetails>;
  readonly attachments: Attachments;
  /** Answers of experts of which tsukibito has got only a part, by the conversation that asked */
  readonly answers: ChatStore<string>;
  readonly repositories: Repositories;
  readonly programs: Programs;
  readonly usage: UsageLog;
  readonly triggers: Triggers;
  readonly pullRequests: PullRequestWatch;
  readonly reviews: CodeReviews;
  readonly standards: Standards;
  readonly reviewRequests: ReviewRequests;
  readonly helpers: TaskHelpers;
  readonly desk: TaskDesk;
  readonly appDesk: AppDesk;
  readonly ongoing: Ongoing;
  /** The part of the ongoing conversation that the user sees until the first message is in the next one */
  #leaving?: string;
  /** What there is to tell at the beginning of a day */
  readonly #tell: () => Promise<Told>;
  readonly notes: NoteLog;
  readonly replyUsage: ReplyUsage;
  readonly permissions: PermissionStore;
  readonly judged: JudgedSteps;
  readonly offers: Offers;
  readonly judge: Judge;
  readonly secrets: SecretGuard;
  readonly testRuns = new TestRuns();
  /** What has to hold before the work of a request counts as done */
  readonly conditions: Conditions;
  readonly lineNotes: LineNotes;
  readonly unsolved = new Unsolved();
  readonly solutions: Solutions;
  readonly knownWays: KnownWays;
  readonly #improvements: Improvements;
  readonly #checkups: Checkups;
  /** null where the app has no browser */
  readonly browsers: Browsers | null;
  readonly accounts: CopilotAccounts;
  readonly diagrams: AgentOptions["diagrams"];
  readonly #engine: Engine;
  readonly #home: string;
  readonly #homeFolder: HomeFolder;
  /** What the settings let commands read */
  readonly #open: string[];
  readonly #config: Config;
  readonly #mcpServers: Config["mcpServers"];
  readonly #dispatcher: Dispatcher;
  readonly #tasks: Tasks;
  readonly #daily: { tasks: DailyTokens; reviews: DailyTokens; comments: DailyTokens };
  readonly #commentTokens: () => number;
  readonly #chats = new Map<string, Chat>();
  readonly #news = new WeakMap<Chat, ProjectNews>();
  /** Conversations whose commands can start the programs of their copies */
  readonly #ready = new WeakSet<Chat>();
  /** Of conversations with tsukibito. Only for notifications, so a restart may lose it */
  readonly #wentOn = new Map<string, ChatSummary["wentOn"]>();
  #creating = 0;
  readonly #opening = new Map<string, Promise<Chat | undefined>>();
  readonly #closing = new Map<string, Promise<void>>();
  readonly #copyWatch = new CopyWatch(
    (chatId) => this.compareCopies(chatId),
    (chatId, copies) => {
      const changes = copies.filter(({ files }) => files.length > 0).map(({ repository, files }) => ({ repository, files }));
      this.#chats.get(chatId)?.showChanges(changes);
    },
  );
  readonly #sweeper: NodeJS.Timeout;

  private constructor(
    config: Config,
    home: string,
    { onSignedIn = () => {}, choices, parallelRequests, permissions, tasks, settings, actions, situation, briefParts, diagrams, tokensPerDay, openView }: AgentOptions,
  ) {
    this.browsers = openView
      ? new Browsers({
          openView,
          own: () => `http://localhost:${config.port}`,
          onChange: (id, browser) => this.#chats.get(id)?.showBrowser(browser),
          isAtWork: (id) => this.#chats.get(id)?.state.running ?? false,
        })
      : null;
    this.#home = home;
    this.#config = config;
    this.#tasks = tasks;
    this.diagrams = diagrams;
    this.#mcpServers = mcpServers(config);
    this.experts = new Experts(config, home, choices);
    this.projects = new Projects(home);
    this.requests = new Requests(join(home, "requests.json"));
    this.conditions = new Conditions(this.requests, (id) => this.#chats.get(id)?.showConditions());
    this.lineNotes = new LineNotes(this.requests, (id) => this.#chats.get(id)?.showLineNotes());
    this.inquiries = new Inquiries(join(home, "inquiries.json"));
    this.graphs = new GraphStore(join(home, "graphs"));
    this.pictures = new ChatStore(join(home, "pictures"));
    this.evidence = new ChatStore(join(home, "evidence"));
    this.attachments = new Attachments(home);
    this.answers = new ChatStore(join(home, "answers"));
    this.permissions = new PermissionStore(join(home, "permissions.json"));
    const isAllowed = (target: Target) => this.permissions.allows(target);
    this.solutions = new Solutions(join(home, "solutions.json"), isAllowed, (id) => this.#modelOf(id));
    this.knownWays = new KnownWays(join(home, "known-ways.json"));
    this.#checkups = new Checkups(join(home, "checkups.json"));
    this.#improvements = new Improvements(join(home, "improvements.json"), (target, repository) =>
      this.permissions.allows({ kind: "command", target, repository }),
    );
    // Named when it held only what has passed.
    this.judged = new JudgedSteps(join(home, "passed.json"));
    this.offers = new Offers(join(home, "offers.json"), this.judged, this.permissions);
    this.secrets = new SecretGuard(home, config, (id) => this.#chats.get(id)?.showKept());
    this.repositories = new Repositories(home, config.gitPath);
    this.#homeFolder = homeFolder(config.sandbox, home);
    this.#open = [...openHome(this.#homeFolder), ...this.#homeFolder.open];
    this.programs = new Programs(home, this.#homeFolder);
    this.standards = new Standards(home, sharedExperts(config, home)?.directory ?? null);
    this.reviews = new CodeReviews(home, this.repositories, this.standards);
    this.usage = new UsageLog(join(home, "usage"));
    this.notes = new NoteLog(home);
    this.replyUsage = new ReplyUsage(home);
    this.pullRequests = new PullRequestWatch(home, {
      program: config.gitPath,
      isPaused: (chatId) => this.projects.isPaused(chatId),
      // It may go on with something else even if it can't get the checks to pass.
      beginsByItself: (chatId) => ["begins", "stuck"].some((each) => each === this.#onComments(chatId)),
      isBusy: (chatId) => this.#isInProgress(chatId),
      begin: (chatId, feedback) => this.#beginWithFeedback(chatId, feedback),
      onFailure: (chatId, address) => this.#checkups.failed(chatId, placeOf(address)),
      onEnd: (chatId, at) => this.#endWithPullRequests(this.requests.threadOf(chatId) ?? chatId, at),
    });
    this.triggers = new Triggers(home, {
      start: (...run) => this.#startTrigger(...run),
      isRunning: (chatId) => {
        const all = this.requests.withHelpers(chatId);
        return all.some((id) => this.#dispatcher.messages(id).some(isAutomatic));
      },
      isPaused: (project) => this.projects.has(project) && this.projects.stateOf(project) !== "active",
    });
    const { requests, triggers, usage, reviews } = this;
    // Without its conversation, nobody knows if a run was a task or a review. Then it counts for both, to be safe.
    this.#daily = {
      tasks: new DailyTokens({
        ...{ triggers, usage, limit: tokensPerDay.tasks },
        includes: ({ chatId, onComments }) => {
          const { trigger } = requests.get(requests.threadOf(chatId) ?? chatId) ?? {};
          return !onComments && !trigger && !reviews.has(chatId);
        },
      }),
      reviews: new DailyTokens({
        ...{ triggers, usage, limit: tokensPerDay.reviews },
        includes: ({ chatId, onComments }) => !onComments && (!requests.get(chatId) || reviews.has(chatId)),
      }),
      comments: new DailyTokens({
        ...{ triggers, usage, limit: tokensPerDay.comments },
        includes: ({ onComments = false }) => onComments,
      }),
    };
    this.#commentTokens = tokensPerDay.comments;
    this.ongoing = new Ongoing(join(home, "ongoing.json"));
    this.#tell = async () => {
      const [chats, now] = await Promise.all([this.chats(), situation()]);
      const known = { chats, tasks: tasks.list().tasks };
      const parts = briefParts();
      const monday = parts.includes("week") ? weekToTell(now) : null;
      const lastWeek = monday && sumUp(await this.week(monday));
      const brief = composeBrief({ ...known, situation: now, parts, lastWeek: lastWeek || null });
      return { brief, lines: describeBrief(brief, known) };
    };
    this.appDesk = new AppDesk({ agent: this, tasks, settings, actions });
    this.desk = new TaskDesk({ tasks, situation, leave: (id) => this.leaveTask(id) });
    this.helpers = new TaskHelpers({ ...this, tasks, daily: this.#daily.tasks });
    this.reviewRequests = new ReviewRequests(home, {
      repositories: () => [...this.#knownRepositories().map(({ address }) => address), ...reviews.repositories],
      stateOf: (url) => {
        const chatId = reviews.chatOf(url);
        if (chatId === undefined) return "none";
        return requests.get(chatId)?.done && reviews.standing(chatId)?.sent ? "sent" : "open";
      },
      isPaused: () => triggers.paused,
      mayStart: () => this.#daily.reviews.mayStart(),
      start: (url) => this.#reviewUnasked(url),
      program: config.gitPath,
    });
    this.#dispatcher = new Dispatcher(new Outbox(join(home, "outbox")), {
      limit: parallelRequests,
      counts: (chatId) => this.requests.get(chatId) !== undefined,
      paused: (message) => this.projects.isPaused(message.chatId) || this.#isStopped(message),
      resumes: ({ chatId }) => this.#mayResume(chatId),
      open: (message) => this.#openFor(message),
      compose: (message) => this.#compose(message),
      onQueue: (chatId) => this.#showQueue(chatId),
      onEnd: (message, ending) => this.#ended(message, ending),
    });
    const hooks: EngineHooks = {
      review: async (chatId, action, givenUp) => {
        const verdict = await this.#chats.get(chatId)?.review(action, givenUp);
        if (!verdict) return { allowed: false, reason: "The user is not available." };
        if (verdict.allowed) this.#noteAction(chatId, action);
        else if (action.kind === "command" && verdict.reason.startsWith(DECLINED) && this.unsolved.has(chatId)) {
          return { allowed: false, reason: `${verdict.reason} ${LESS}` };
        }
        return verdict;
      },
      noteRead: (chatId, path) => this.#noteAction(chatId, { kind: "read", path }),
      hide: (chatId, request) => this.secrets.hide(chatId, request),
      readGraph: (chatId, graphId) => this.graphs.read(chatId, graphId),
      afterCommand: (chatId, run) => this.#afterCommand(chatId, run),
      stopped: async (chatId, command) => {
        this.testRuns.note(chatId, { command, exitCode: null });
        const copies = this.#copiesFor(chatId);
        this.solutions.stopped(chatId, command, copies);
        this.unsolved.stopped(chatId, command, copies);
        const again = await this.#openProgramsOf(chatId, { command, output: "", exitCode: null });
        if (again === null) this.#improvements.stopped(chatId, command, copies);
        return again;
      },
      ending: async (chatId) => {
        const commands = this.unsolved.take(chatId);
        // If a card asks the user something, it goes on once they have answered.
        const goesOn = this.inquiries.of(chatId) !== undefined || this.#willGoOn(chatId);
        const needsProof = this.conditions.current(chatId) !== undefined && !goesOn;
        const news = [
          commands.length > 0 ? describeUnsolved(commands) : null,
          this.conditions.news(chatId),
          needsProof ? this.conditions.remind(chatId, await this.compareCopies(chatId)) : null,
          goesOn ? null : this.lineNotes.remind(chatId, this.#dispatcher.waiting(chatId).flatMap(({ parts = [] }) => parts)),
        ];
        const text = news.filter((each) => each !== null).join("\n\n");
        return text ? beforeEnd(text) : null;
      },
      leaves: (chatId, command) => this.#chats.get(chatId)?.leaves(command) ?? false,
    };
    const copilot = new CopilotEngine(config, home, hooks, onSignedIn);
    this.#engine = new Engines(new ClaudeEngine(config, home, hooks), copilot);
    this.judge = new Judge({
      settings: permissions,
      models: () => this.models(),
      ask: (prompt) => this.#engine.ask(prompt),
      closestEffort: (wanted, model) => this.#closestEffort(wanted, model),
      withoutSecrets: (text) => this.secrets.withoutSecrets(text),
      orderOf: (chatId) => this.#orderOf(chatId),
      count: (id, model, used) => this.#count(used, { id, model, automatic: this.#chats.get(id)?.automatic ?? false }),
    });
    this.accounts = copilot.accounts;
    this.history = new History(this.#engine);
    this.#sweeper = setInterval(() => void this.#closeUnused(), SWEEP_INTERVAL_MS);
  }

  static async start(config: Config, home: string, options: AgentOptions): Promise<Agent> {
    const agent = new Agent(config, home, options);
    await agent.#engine.start();
    agent.triggers.start();
    agent.pullRequests.start();
    agent.reviewRequests.start();
    agent.goOn();
    return agent;
  }

  /** Whether a conversation is being started, opened or answered */
  get busy(): boolean {
    return this.#creating > 0 || this.#opening.size > 0 || this.#dispatcher.busy;
  }

  /** Begins what waits, as far as the settings allow it. */
  goOn(): void {
    this.#dispatcher.next();
  }

  async models(): Promise<Models> {
    const { options, problems } = await this.#engine.models();
    return { options: putFirst(options, this.#config.defaultModel), problems };
  }

  /** What was kept from the models and from others, newest first */
  async keptSecrets(): Promise<ShownSecret[]> {
    const titles = await this.#titles();
    return this.secrets.list().map((kept) => ({ ...kept, title: titles.get(kept.chatId ?? "") ?? null }));
  }

  /** Where the glossary finds its terms. They go to a model, so there is no secret in them. */
  async termTexts(): Promise<TermText[]> {
    const texts = await readTermTexts(this.experts, this.projects);
    return texts.map(({ source, text }) => ({ source, text: this.secrets.withoutSecrets(text) }));
  }

  /** What the user has written in a conversation, newest first */
  async saidIn(id: string): Promise<string[]> {
    const { askedBy, trigger } = this.requests.get(id) ?? {};
    // The user may have deleted it.
    const messages = await this.history.read(id).catch(() => []);
    // An earlier part of the ongoing conversation is asked for by itself.
    const before = this.ongoing.get(id) ? [] : await this.#before(id);
    return saidIn([...before, ...messages], askedBy !== undefined || trigger !== undefined);
  }

  /** What the judge has let pass and stopped, newest first */
  async judgedSteps(): Promise<ShownJudged[]> {
    const titles = await this.#titles();
    return this.judged.list().map((judged) => ({ ...judged, title: titles.get(judged.chatId) ?? null }));
  }

  async #titles(): Promise<Map<string, string>> {
    const chats = await this.chats();
    return new Map(chats.map(({ id, title }) => [id, this.secrets.withoutSecrets(title)]));
  }

  /** Newest first. With a query, only conversations that contain its words. */
  async chats(query = ""): Promise<ChatSummary[]> {
    const begun = await (query.trim()
      ? this.history.search(query, (id) => this.#label(id))
      : this.history.list());
    const chats = [...this.#notBegun(begun, query), ...begun];
    const projects = this.projects.ofAll();
    return chats
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((chat) => ({
        ...{ ...chat, project: projects.get(chat.id) },
        ...{ inquiry: this.inquiries.of(chat.id), notes: this.notes.of(chat.id), part: this.#partOf(chat.id) },
      }))
      .map((chat) => {
        const record = this.requests.get(chat.id);
        const resumesAt = this.#dispatcher.resumesAt(chat.id);
        if (!record) {
          const { approvals = [] } = this.#chats.get(chat.id)?.state ?? {};
          const questions = approvals.length > 0 ? approvals : undefined;
          return { ...chat, questions, resumesAt, wentOn: this.#wentOn.get(chat.id) };
        }
        const request = this.#progress(chat.id, record);
        return { ...chat, title: record.title ?? chat.title, resumesAt, request };
      });
  }

  /** What has ended in the week of a day, what was left at its end or is left now, and what ran by itself */
  async week(day: string): Promise<Week> {
    const chats = await this.chats();
    const begun = new Map(chats.map(({ id, startedAt }) => [id, startedAt]));
    const putAway = this.projects.list().filter(({ state }) => state === "archived").map(({ id }) => id);
    return lookBack(mondayOf(day), {
      // Whoever took a request over got a conversation of their own, but it had begun before.
      chats: chats.map((chat) => {
        const [first] = this.requests.get(chat.id)?.former ?? [];
        return { ...chat, startedAt: (first && begun.get(first.id)) ?? chat.startedAt };
      }),
      tasks: this.#tasks.all,
      triggers: this.triggers.history(),
      endingsOf: (id) => this.requests.get(id)?.endings ?? [],
      isPutAway: (project) => putAway.includes(project),
      now: new Date(),
    });
  }

  /** Starts a conversation, with tsukibito unless an expert is named. */
  async create(model: string, { expert, project, ongoing }: Belonging = {}): Promise<Chat> {
    this.#creating++;
    try {
      const id = this.#engine.newId(model);
      if (ongoing) await this.#goOnIn(id, expert ?? project);
      if (project !== undefined) this.projects.addChat(id, project);
      return await this.#begin(id, model, expert === undefined ? undefined : { expert, done: false });
    } finally {
      this.#creating--;
    }
  }

  /** Has the ongoing conversation go on in a new one, for another day or another topic. */
  async #goOnIn(next: string, other: string | undefined): Promise<void> {
    if (other !== undefined) throw new UserError("bad-request");
    const { last } = this.ongoing;
    const isUnused = last && (await this.#read(last.id)).length === 0;
    const isSameDay = last?.day === localDay(new Date());
    const told = isSameDay ? isUnused && last.told : await this.#tell();
    // Another window can have begun one meanwhile.
    if (last !== this.ongoing.last || (last && this.#isOpen(last.id))) throw new UserError("busy");
    this.ongoing.add(next, told || undefined);
    if (!last) return;
    this.#passOn(last.id, next);
    // The first message didn't get there.
    if (isUnused) this.ongoing.remove(last.id);
  }

  /** Has another conversation of tsukibito get what this one still waits for. */
  #passOn(id: string, next: string): void {
    for (const [each, record] of this.requests.all) {
      const { reportTo, replies } = record;
      const isShown = replies?.chatId === id;
      if (reportTo !== id && !isShown) continue;
      this.requests.set(each, {
        ...record,
        reportTo: reportTo === id ? next : reportTo,
        replies: isShown ? { ...replies, chatId: next } : replies,
      });
    }
    this.inquiries.move(id, next);
    this.judged.leave(id);
    this.offers.leave(id);
    const { results } = this.#dispatcher.held(id) ?? {};
    this.#dispatcher.hold(id);
    this.#dispatcher.hold(next, results);
  }

  /** Where a conversation goes on now, which is somewhere else only for the ongoing one */
  #whereNow(chatId: string): string {
    return this.ongoing.get(chatId) ? this.ongoing.last!.id : chatId;
  }

  #partOf(id: string): TalkPart | undefined {
    const part = this.ongoing.get(id);
    if (!part) return undefined;
    // At midnight, a reply ends where it has begun.
    const goesOn = part.day === localDay(new Date()) || this.#isOpen(id);
    const isLast = id === (this.#leaving ?? this.ongoing.last!.id);
    return { day: part.day, number: this.ongoing.numberOf(id), isCurrent: isLast && goesOn };
  }

  /**
   * What was said on a day or about a topic of the ongoing conversation, with the line that it begins
   * with. `until` is the first part of it to leave out.
   */
  async readPart(id: string, until?: string): Promise<Message[]> {
    const parts = this.ongoing.topicOf(id).map((part) => part.id);
    if (parts.length === 0) throw new UserError("chat-not-found", undefined, 404);
    const wanted = until === undefined ? parts : parts.slice(0, parts.indexOf(until));
    const said = wanted.map(async (each) => {
      const by = { expert: null, request: each };
      return (await this.#read(each)).map((message) => ({ ...this.#complete(each, message), by }));
    });
    return [...this.#beginOf(parts[0]!), ...(await Promise.all(said)).flat()];
  }

  async #read(id: string): Promise<Message[]> {
    return this.#chats.get(id)?.state.messages ?? (await this.#engine.read(id, { graphs: true }).catch(() => []));
  }

  #beginOf(id: string): Message[] {
    const { day, told } = this.ongoing.get(id)!;
    const line: Message = { id: `${id}-part`, role: "part", text: day === this.ongoing.before(id)?.day ? "" : day };
    return told ? [line, { id: `${id}-brief`, role: "brief", text: "", brief: told.brief }] : [line];
  }

  /**
   * Has the review agent look at the pull request that the message names, in the conversation about
   * it if there is one. Returns the conversation.
   */
  async startReview({ model, ...message }: UserMessage): Promise<string> {
    const found = await this.reviews.find(message.text, this.#knownRepositories());
    const known = this.reviews.chatOf(found.url);
    const chat = known && (await this.open(known));
    if (!chat || !canSwitch(chat.state.model ?? "", model)) {
      return this.#beginReview(found, { chatId: this.#engine.newId(model), model, ...message });
    }
    await this.send(known, { model, ...message });
    return known;
  }

  /** Someone has asked the user for a review, and the user lets the agent begin by itself. */
  async #reviewUnasked(url: string): Promise<void> {
    const message = { text: url, maxTokens: "shared" as const };
    const chatId = this.reviews.chatOf(url);
    if (chatId) return void this.#dispatch({ chatId, ...message }).catch(() => {});
    const { model, effort } = await this.#choose(null);
    const found = await this.reviews.find(url, this.#knownRepositories());
    this.#beginReview(found, { chatId: this.#engine.newId(model), model, effort, ...message });
  }

  #beginReview(found: FoundPullRequest, message: Launch): string {
    const { title, workspace } = found;
    this.reviews.add(message.chatId, found);
    const automatic = message.maxTokens !== undefined || undefined;
    return this.#launch(message, { expert: null, title, workspace, automatic });
  }

  /** Puts the drafts of a review on GitHub. The request is then done. */
  async sendReview(id: string, decision: ReviewDecision): Promise<void> {
    await this.reviews.send(id, decision);
    this.finishRequest(id);
  }

  /**
   * Opens a conversation. Returns undefined if it doesn't exist. `begins` is for the message that is
   * about to be answered there. Others leave it alone while there is one.
   */
  async open(id: string, begins = false): Promise<Chat | undefined> {
    await this.#closing.get(id);
    const chat = this.#chats.get(id);
    // What the user has opened just once, in answer to a question, still counts for the message that begins.
    const isOutdated = chat && (begins || !this.#dispatcher.isActive(id)) && this.#isOutdated(id, chat, !begins);
    if (isOutdated) await this.#close(id, chat);
    const opened = this.#chats.get(id) ?? this.#opening.get(id);
    if (opened) return opened;

    // Others who open it in the meantime share this attempt instead of resuming it twice.
    const opening = this.#resume(id).finally(() => this.#opening.delete(id));
    this.#opening.set(id, opening);
    return opening;
  }

  /** Called when the user opens a conversation. */
  opened(id: string): void {
    this.#markRead(id);
    this.#copyWatch.look(id);
  }

  #markRead(id: string): void {
    for (const [each, record] of this.requests.all) {
      // tsukibito tells the user about the requests that were made in its conversation.
      const seen = each === id || (record.askedBy && this.#whereNow(record.askedBy.chatId) === id);
      const unopened = each === id ? undefined : record.unopened;
      if (seen && (record.unread || unopened !== record.unopened)) {
        this.requests.set(each, { ...record, unread: undefined, unopened });
      }
    }
  }

  /** Puts a request away that the user is through with, or gets it back. */
  tidyRequest(id: string, tidied: boolean): void {
    const record = this.requests.get(id);
    if (!record) throw new UserError("chat-not-found", undefined, 404);
    if (this.#isInProgress(id)) throw new UserError("busy");
    this.requests.set(id, { ...record, tidied: tidied || undefined, unread: undefined, unopened: undefined });
    if (!tidied) return;
    this.inquiries.close(id);
    for (const each of this.requests.withHelpers(id)) this.pullRequests.settle(each);
  }

  /** Gives a request another title. */
  renameRequest(id: string, title: string): void {
    const record = this.requests.get(id);
    if (!record) throw new UserError("chat-not-found", undefined, 404);
    this.requests.set(id, { ...record, title });
  }

  /** Asks a model for a title that fits what a request is about by now. It isn't saved. */
  async suggestTitle(id: string, signal: AbortSignal): Promise<string> {
    const chat = (await this.chats()).find((chat) => chat.id === id);
    const record = this.requests.get(id);
    if (!chat || !record) throw new UserError("chat-not-found", undefined, 404);
    const { steps, conclusion, gist } = record;
    const work = { title: chat.title, messages: await this.#incoming(id), steps, result: conclusion ?? gist };
    // It stays with the supplier of the conversation, which only an open one names.
    const own = (await this.open(id))?.state.model ?? record.model;
    const model = await this.judge.modelFor(own ?? (await this.#choose(record.expert, this.projects.of(id))).model);
    const { text, used } = await this.#engine.ask({
      model,
      effort: await this.#closestEffort("low", model),
      instructions: NAMING,
      text: this.secrets.withoutSecrets(describeWork(work)),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TITLE_TIMEOUT_MS)]),
    });
    for (const event of used) this.#count(event, { id, model, automatic: false });
    const title = readTitle(text);
    if (title === undefined) throw new UserError("no-title");
    return title;
  }

  /** Has a small model change diagrams as the user wants. null if an expert has to do it. Nothing has changed then */
  async correctDiagrams(
    project: string,
    { chat, model: current, ...wish }: Wish & { chat?: string; model: string },
    signal: AbortSignal,
  ): Promise<Correction | null> {
    const model = await this.judge.modelFor(current);
    return correctDiagrams(this.projects, project, { ...wish, ...this.diagrams() }, async (text) => {
      // With something else in its place, a line would lose it.
      if (this.secrets.withoutSecrets(text) !== text) return { text: "", tokens: 0 };
      try {
        const { text: answer, used } = await this.#engine.ask({
          model,
          effort: await this.#closestEffort("low", model),
          instructions: CORRECTING,
          text,
          signal: AbortSignal.any([signal, AbortSignal.timeout(CORRECTION_TIMEOUT_MS)]),
        });
        for (const event of used) this.#count(event, { id: chat ?? project, model, automatic: false, project });
        return { text: answer, tokens: used.reduce((sum, { usage }) => sum + usage.input + usage.output, 0) };
      } catch (error) {
        if (!signal.aborted) console.error("Nobody has corrected a diagram", error);
        return { text: "", tokens: 0 };
      }
    });
  }

  /** Answers a question for permission if that is what the user has written. A small model reads it. */
  async answerInWords(
    id: string,
    approvalId: string,
    { text: wrote, offersAll }: { text: string; offersAll: boolean },
    signal: AbortSignal,
  ): Promise<Consent> {
    const chat = await this.open(id);
    const question = chat?.state.approvals.find((approval) => approval.id === approvalId);
    if (!chat || !question) throw new UserError("approval-over", undefined, 409);
    const answer = await this.judge.readAnswer(question, wrote, { id, model: chat.state.model! }, signal);
    const consent = readConsent(answer, question, offersAll);
    const said = isPassedOn(consent) ? wrote : undefined;
    if (consent.decision && !chat.answer(approvalId, consent.decision, said)) throw new UserError("approval-over", undefined, 409);
    return consent;
  }

  /** Whoever works on a request says which steps it takes, or else keeps to those from before. */
  showSteps(id: string, done: number, names = this.requests.get(id)?.steps?.names): void {
    const record = this.requests.get(id);
    if (!record) throw new UserError("chat-not-found", undefined, 404);
    if (!names) throw new Error("Name the steps first");
    this.requests.set(id, { ...record, steps: { names, done: Math.min(done, names.length) } });
  }

  /**
   * Puts another expert of the project in charge of a thread, or tsukibito with null. They get a
   * conversation of their own, and hear with the next message what has come of the thread so far.
   * Returns its id.
   */
  async changeLead(id: string, expert: string | null): Promise<string> {
    const project = this.projects.of(id);
    const { title } = (await this.chats()).find((chat) => chat.id === id) ?? {};
    const messages = this.#chats.get(id)?.state.messages ?? (await this.#engine.read(id).catch(() => []));
    const usual = await this.#choose(expert, project);
    const record = this.requests.get(id);
    if (!record || title === undefined) throw new UserError("chat-not-found", undefined, 404);
    const isThread = project !== undefined && !this.reviews.has(id) && this.requests.threadOf(id) === undefined;
    if (!isThread || expert === record.expert) throw new UserError("bad-request");
    if (!this.projects.includes(project, expert)) {
      throw new UserError("expert-not-in-project", this.experts.get(expert!).name);
    }
    if (this.#isInProgress(id)) throw new UserError("busy");

    // From here on nothing can come in between.
    const next = this.#engine.newId(usual.model);
    this.projects.addChat(next, project);
    this.attachments.share(next, this.attachments.of(id));
    const until = messages.filter(isIncoming).length;
    const isKept = this.requests.passOn(id, { id: next, expert, title, model: usual.model, until });
    this.inquiries.move(id, next);
    this.#tasks.passOn(id, next);
    this.triggers.passOn(id, next);
    this.judged.leave(id);
    this.offers.leave(id);
    const { results } = this.#dispatcher.held(id) ?? {};
    this.#dispatcher.hold(id);
    this.#dispatcher.hold(next, results);
    // Its instructions and tools are those of someone who helps now.
    const chat = this.#chats.get(id);
    if (!isKept) await this.delete(id);
    else if (chat) await this.#close(id, chat);
    return next;
  }

  /** What was said in a thread until whoever is in charge now took over */
  async #before(chatId: string): Promise<Message[]> {
    if (this.ongoing.get(chatId)) {
      const last = this.ongoing.before(chatId);
      return [...(last ? await this.readPart(last.id) : []), ...(await this.readPart(chatId, chatId))];
    }
    const { former = [], expert = null } = this.requests.get(chatId) ?? {};
    const parts = former.map(async ({ id, expert: from, until }, index): Promise<Message[]> => {
      // The user may have deleted it.
      const messages = await this.#engine.read(id, { graphs: true }).catch(() => []);
      const incoming = messages.flatMap((message, at) => (isIncoming(message) ? at : []));
      const said = messages.slice(0, incoming[until]).map((message) => this.#complete(id, message));
      const to = index + 1 < former.length ? former[index + 1]!.expert : expert;
      return [
        ...said.map((message) => ({ ...message, by: { expert: from, request: id } })),
        { id: `${id}-handover`, role: "handover", text: "", handover: { from, to } },
      ];
    });
    return (await Promise.all(parts)).flat();
  }

  /** What whoever has taken over a thread has to know with the first message */
  #handoverTo(chatId: string, isFirst: boolean): Handover | undefined {
    const { former, steps, title = "" } = this.requests.get(chatId) ?? {};
    const last = former?.at(-1);
    if (!last || !isFirst) return undefined;
    const files = this.attachments.of(chatId).map((file) => this.#describeFile(chatId, file));
    const [said, answered] = this.#endOf(this.#chats.get(chatId)!.state.before, ANSWERS_LENGTH);
    return { id: last.id, title, from: this.#nameOf(last.expert), canHelp: last.expert !== null, said, answered, files, steps, conditions: this.conditions.current(chatId) };
  }

  /**
   * What tsukibito has to know with the first message of a conversation. In the ongoing one, that is
   * also the first one of a day, or after a pause.
   */
  async #recall(chatId: string): Promise<{ recall?: Recall; told?: string[] }> {
    if (this.requests.get(chatId)) return {};
    const project = this.projects.of(chatId);
    const active = project === undefined ? this.projects.active() : [];
    const requests = [...glanceAtProjects(active), ...glanceAtRequests(await this.chats(), project, this.projects.list())];
    const topic = this.ongoing.topicOf(chatId);
    const [first] = topic;
    if (!first) return { told: requests };
    const told = [...(first.told?.lines ?? []), ...this.desk.glance(), ...requests];
    const day = this.ongoing.before(chatId);
    const isPause = topic.length > 1;
    const parts = isPause ? topic.slice(0, -1) : day && day.day !== first.day ? this.ongoing.topicOf(day.id) : [];
    const last = parts.at(-1);
    if (!last) return { told };
    const ids = parts.map(({ id }) => id);
    const before = this.#chats.get(chatId)!.state.before.filter(({ by }) => by && ids.includes(by.request));
    const files = this.takeFiles(chatId, last.id, before.flatMap(({ files = [] }) => files));
    const [said, answered] = this.#endOf(before, RECALL_LENGTH);
    return { recall: { ids, day: isPause ? undefined : last.day, said, answered, files }, told };
  }

  /**
   * Names files of another conversation as this one can open them. Those of its project are open to it.
   * A part of the ongoing conversation gets those of the other parts, perhaps with another name.
   */
  takeFiles(chatId: string, from: string, names: string[]): AttachedFile[] {
    if (this.ongoing.get(chatId) && this.ongoing.get(from)) {
      const files = this.attachments.of(from).filter(({ name }) => names.includes(name));
      return files.map((file) => this.#describeFile(chatId, this.attachments.take(chatId, file)));
    }
    const project = this.projects.of(chatId);
    if (project === undefined || this.projects.of(from) !== project) return [];
    const files = this.attachments.among([from]).filter(({ file }) => names.includes(nameOf(file)));
    return files.map(({ file, size }) => ({ name: file, toOpen: { bytes: size, tool: READ_ATTACHMENT } }));
  }

  /** What the user has attached to messages in a project, newest first */
  sentTo(project: string): SentFile[] {
    return this.attachments.among(this.projects.chatsOf(project));
  }

  /** Finds a file of a conversation by its name. It gets one of its project that it doesn't have yet. */
  async takeFile(chatId: string, name: string): Promise<AttachedFile & { file: Attachment }> {
    const project = this.projects.of(chatId);
    const found = project !== undefined && this.attachments.find(this.projects.chatsOf(project), name);
    const file = found ? this.attachments.take(chatId, found) : this.attachments.get(chatId, name);
    await this.#chats.get(chatId)!.openAttached(this.attachments.foldersOf(chatId));
    return { ...this.#describeFile(chatId, file), file };
  }

  /** What the user has said, and what was answered last */
  #endOf(messages: Message[], room: number): [said: string, answered: string] {
    const asked = messages.flatMap((message) => (message.role === "user" && (message.text || message.parts) ? withAbout(message) : []));
    const answer = messages.findLast(({ role }) => role === "assistant")?.text ?? "";
    return shorten([asked.join("\n\n"), answer], room) as [string, string];
  }

  /** Called when whoever works on a request says that it is done. Throws what is left to verify if they have changed code for it. */
  async checkDone(id: string): Promise<void> {
    const copies = await this.compareCopies(id);
    const left = this.conditions.describeLeft(id);
    if (left !== null && copies.some(({ isChanged }) => isChanged)) throw new Error(left);
  }

  /**
   * Without a conclusion, the user ends it, whatever is left to do. `reply` is for whoever has given
   * the user the task that the request is about.
   */
  finishRequest(id: string, conclusion?: string, reply?: string): void {
    const record = this.requests.get(id);
    if (!record) throw new UserError("chat-not-found", undefined, 404);
    if (conclusion === undefined && this.requests.helpersOf(id).some((each) => this.#isOpen(each))) {
      throw new UserError("busy");
    }
    if (conclusion === undefined) this.requests.set(id, { ...record, done: true });
    else {
      const steps = record.steps && { ...record.steps, done: record.steps.names.length };
      this.requests.set(id, { ...record, done: true, conclusion, steps });
    }
    this.inquiries.close(id);
    this.#tasks.prepare(id, reply);
    // An expert does this during its last reply, the user at any time after it.
    if (this.#isOpen(id)) return;
    this.pullRequests.settle(id);
    this.#dropResult(id);
    this.#report(id);
  }

  /**
   * Once the pull requests of a request have been merged or closed, its last answer waits for nobody.
   * It does if someone has said something since, or work is left.
   */
  #endWithPullRequests(id: string, at: string): void {
    const { done, settledAt = at, steps } = this.requests.get(id) ?? { done: true };
    const isOpen = this.requests.withHelpers(id).some((each) => this.pullRequests.isOpen(each));
    const isLeft = steps !== undefined && steps.done < steps.names.length;
    if (done || isOpen || isLeft || Date.parse(settledAt) > Date.parse(at) || this.inquiries.of(id) || this.#isInProgress(id)) return;
    this.finishRequest(id);
  }

  /**
   * Sends a message from the user. While a reply is in progress, it waits for its turn. Returns the
   * conversation that it has gone to, which is another one if the ongoing one goes on there after a pause.
   */
  async send(chatId: string, { uploads = [], ...message }: UserMessage): Promise<string> {
    await this.#checkModel(chatId, message.model);
    // Another window can have had it go on meanwhile.
    const from = this.ongoing.topicOf(chatId).at(-1)?.id ?? chatId;
    const id = this.#isTooLong(from) ? this.#leave(from, message.model) : from;
    const parts = message.parts && this.lineNotes.add(id, message.parts);
    try {
      const attachments = this.attachments.keep(id, uploads);
      await this.#dispatch({ chatId: id, ...message, parts, attachments, direct: true });
    } catch (error) {
      // The next attempt finds everything as it was.
      this.lineNotes.takeBack(id, parts);
      if (id !== from && !this.#isOpen(id)) await this.#delete(id);
      throw error;
    } finally {
      if (id !== from) this.#leaving = undefined;
    }
    if (notesIn(parts).length > 0) this.#declineChanges(id);
    return id;
  }

  /** Whoever has notes on a change doesn't agree to it yet. The agent would wait for the answer, and the notes for the agent. */
  #declineChanges(id: string): void {
    const chat = this.#chats.get(id);
    const asked = chat?.state.approvals.filter(({ kind }) => kind === "change") ?? [];
    for (const { id } of asked) chat!.answer(id, "deny", "My notes on its lines come with the next message. End your answer");
  }

  /** Whether the ongoing conversation goes on in another part, because this one would be charged in full again */
  #isTooLong(id: string): boolean {
    const { last } = this.ongoing;
    if (last?.id !== id || !this.ongoing.isTooLong(last) || this.#isOpen(id)) return false;
    // An extract doesn't say what is open there, and what the model wanted to do with an answer.
    const waits = this.requests.all.some(([, { reportTo, followUp, done, problem }]) => {
      return reportTo === id && followUp !== undefined && !done && !problem;
    });
    return !waits && !this.inquiries.of(id) && !this.browsers?.viewOf(id);
  }

  /** Has the ongoing conversation go on in another part, which the user doesn't notice. Returns its id. */
  #leave(id: string, model: string): string {
    const next = this.#engine.newId(model);
    this.#leaving = id;
    this.ongoing.goOnIn(next);
    this.#passOn(id, next);
    this.permissions.share(id, next);
    return next;
  }

  async #checkModel(chatId: string, model: string): Promise<void> {
    const chat = await this.open(chatId);
    if (!chat) throw new UserError("chat-not-found", undefined, 404);
    // Only conversations of Copilot can lack a model.
    if (!canSwitch(chat.state.model ?? "", model)) throw new UserError("engine-fixed");
  }

  /** Sends an expert what the user says to it in a conversation of tsukibito. That takes no model of its own. */
  async reply(id: string, { from, uploads = [], ...message }: ReplyFrom): Promise<void> {
    this.#answerIn(from, id, { text: message.text, quote: message.quote, parts: message.parts });
    const attachments = this.attachments.keep(id, uploads);
    await this.#dispatch({ chatId: id, ...message, attachments, direct: true });
  }

  /** Has the conversation in which the user has dealt with a request show how it goes on. */
  #answerIn(from: string, id: string, said?: Reply): void {
    const record = this.requests.get(id);
    const isElsewhere = this.requests.get(from) && record?.askedBy?.chatId !== from;
    if (!record || isElsewhere || this.projects.of(from) !== this.projects.of(id)) {
      throw new UserError("chat-not-found", undefined, 404);
    }
    const known = record.replies?.chatId === from ? record.replies : undefined;
    const { sent = [], at = new Date().toISOString() } = known ?? {};
    const replies = { chatId: from, sent: said ? [...sent, said] : sent, at };
    // The user goes on with it, so nobody else has to.
    this.requests.set(id, { ...record, replies, reportTo: from, followUp: undefined, told: undefined });
  }

  /** `sha` is the commit that the user was shown. No tool gets here: only the user has a pull request merged. */
  decideMerge(id: string, url: string, sha: string, decision: MergeDecision): void {
    if (this.#isOpen(id)) throw new UserError("busy");
    this.pullRequests.decide(id, url, sha, decision);
  }

  /**
   * Has the expert go on with what checks and people say about its pull requests. In a conversation
   * of tsukibito, `from`, that takes no model of its own.
   */
  async passFeedback(chatId: string, choice: Pick<UserMessage, "model" | "effort"> | { from: string }): Promise<void> {
    if ("model" in choice) await this.#checkModel(chatId, choice.model);
    const { text, settle } = await this.pullRequests.read(chatId, "new");
    if (this.#isOpen(chatId)) throw new UserError("busy");
    if ("from" in choice) this.#answerIn(choice.from, chatId);
    settle(false);
    const chosen = "model" in choice ? choice : {};
    await this.#dispatch({ chatId, ...chosen, text, feedback: true, direct: true });
  }

  /** What checks and people say, for the expert that has opened the pull requests. `again` adds what it has read before. */
  async readFeedback(chatId: string, again: boolean): Promise<string> {
    const asking = this.#dispatcher.current(chatId);
    const { text, settle } = await this.pullRequests.read(chatId, again ? "all" : "new");
    // Whoever was stopped in the meantime doesn't get it.
    if (asking && this.#dispatcher.current(chatId)?.id === asking.id) settle(isAutomatic(asking));
    return text;
  }

  /** What to ask the user before `beginOnComments`. Throws if the request can't have pull requests. */
  askAboutComments(id: string): Question {
    const { expert, title } = this.requests.get(id) ?? {};
    const canChangeCode = this.requests.withHelpers(id).some((each) => this.requests.get(each)?.workspace);
    if (expert === undefined || !canChangeCode) throw new Error("No such request, or it can't change code");
    const { name = expert } = this.experts.list().find(({ id }) => id === expert) ?? {};
    return { kind: "comments", name, title, tokensPerDay: this.#commentTokens(), asksBefore: this.#asksBefore(id) };
  }

  /**
   * Whether experts begin by themselves with what is new on the pull requests of a request, also with
   * what waits. It counts for the whole thread.
   */
  beginOnComments(id: string, on: boolean): void {
    const thread = this.requests.threadOf(id) ?? id;
    const record = this.requests.get(thread);
    if (!record) throw new UserError("chat-not-found", undefined, 404);
    this.requests.set(thread, { ...record, onComments: on || undefined });
    if (on) for (const each of this.requests.withHelpers(thread)) void this.pullRequests.look(each);
  }

  /** Whether changes to a repository leave the computer without a question */
  mayPublish(address: string): boolean {
    return this.permissions.allows({ kind: "repository", target: placeOf(address) });
  }

  /** Whether the user is asked before an expert adds something to the pull requests of a thread */
  #asksBefore(id: string): boolean {
    const everyone = this.requests.withHelpers(this.requests.threadOf(id) ?? id);
    const addresses = everyone.flatMap((each) => this.pullRequests.repositoriesOf(each));
    return addresses.length === 0 || !addresses.every((address) => this.mayPublish(address));
  }

  /** undefined if the user decides when the expert goes on */
  #onComments(id: string): OnComments | undefined {
    if (!this.requests.get(this.requests.threadOf(id) ?? id)?.onComments) return undefined;
    if (this.triggers.paused) return "paused";
    if (!this.#daily.comments.mayStart()) return "used-up";
    return this.requests.withHelpers(id).some((each) => this.pullRequests.isStuck(each)) ? "stuck" : "begins";
  }

  /** The answer also goes to the conversation that asked for the request, which knows only of the one before. */
  #beginWithFeedback(chatId: string, text: string): void {
    const record = this.requests.get(chatId)!;
    const { askedBy, askerGone } = record;
    if (askedBy && !askerGone) {
      // Whoever has asked doesn't go on because of it.
      this.requests.set(chatId, { ...record, reportTo: this.#whereNow(askedBy.chatId), followUp: undefined, told: undefined });
    }
    // If it can't begin, the request says why.
    void this.#dispatch({ chatId, text, feedback: true, maxTokens: "shared" }).catch(() => {});
  }

  /** Shows the user a card with questions or conditions, also in the conversation that a request was made in. */
  async ask(chatId: string, asked: InquiryQuestion[] | Blocked): Promise<void> {
    const { askedBy } = this.requests.get(chatId) ?? {};
    const after: Inquiry["after"] = {};
    for (const place of [chatId, askedBy ? this.#whereNow(askedBy.chatId) : chatId]) {
      // Nobody sees the card there if that conversation has been deleted.
      const saved = () => this.#engine.read(place).catch(() => []);
      const messages = this.#chats.get(place)?.state.messages ?? (await saved());
      after[place] = messages.filter(({ role }) => role === "user").length;
    }
    this.inquiries.open(chatId, asked, after);
  }

  /**
   * Has the user decide about conditions that whoever works on a request can't verify. Throws why
   * nobody is asked about them, or about what is missing.
   */
  async askAbout(chatId: string, whats: string[], about: Omit<Blocked, "conditions">): Promise<void> {
    await this.compareCopies(chatId);
    const conditions = whats.map((text) => {
      const condition = this.conditions.find(chatId, text);
      if (standingOf(condition) === "verified") throw new Error(`"${condition.what}" is verified already`);
      return { id: condition.id, what: condition.what };
    });
    let { needs } = about;
    if (needs) {
      const question = await this.#chats.get(chatId)!.questionFor(this.#toWanted(chatId, about));
      if (question === null) throw new Error("Your commands can read that already. Verify with it");
      if (question.kind === "network") needs = { kind: "site", target: question.site };
    }
    await this.ask(chatId, { conditions, ...about, needs });
  }

  /** What is missing would be open to the commands in all copies, so any of them will do. */
  #toWanted(chatId: string, { needs, why }: Pick<Blocked, "needs" | "why">): Wanted {
    return { ...needs!, place: this.#copiesFor(chatId)[0]?.place ?? "", said: why };
  }

  /** Gives whoever has asked what the user has decided. */
  async decide(chatId: string, { id, answers, way, from }: InquiryAnswer): Promise<void> {
    const inquiry = this.inquiries.of(chatId);
    if (inquiry?.id !== id) throw new UserError("approval-over", undefined, 409);
    const { questions, blocked } = inquiry;
    if (answers.length !== (blocked ? 1 : questions.length)) throw new UserError("bad-request");
    if (way === "allow" ? !blocked?.needs : way && !blocked) throw new UserError("bad-request");
    this.inquiries.close(chatId);
    if (way === "allow") {
      await this.open(chatId);
      // If something has changed since the question, whoever works on it finds that it is still closed.
      await this.askForAccess(chatId, this.#toWanted(chatId, blocked!), "user").catch(() => {});
    }
    if (way === "drop") for (const condition of blocked!.conditions) this.conditions.drop(chatId, condition.id);
    const message = { ...(blocked ? describeDecision(blocked, answers[0]!) : describeAnswers(questions, answers)), answers: true };
    if (from) await this.reply(chatId, { ...message, from });
    else await this.#dispatch({ chatId, ...message, direct: true });
  }

  /**
   * The user has looked themselves whether a condition holds that whoever works on it can't verify.
   * They go on once the user has looked at all of them, and then hear `text`.
   */
  async noteLook(chatId: string, condition: string, { holds, said, text }: { holds: boolean; said: string; text: string }): Promise<void> {
    const copies = await this.compareCopies(chatId);
    const { blocked } = this.inquiries.of(chatId) ?? {};
    const looked = blocked?.conditions.filter(({ id }) => id === condition) ?? [];
    if (looked.length === 0) throw new UserError("approval-over", undefined, 409);
    const evidence = { id: randomUUID(), holds, byUser: true, said, at: new Date().toISOString(), files: treesOf(copies) };
    this.conditions.addEvidence(chatId, condition, evidence);
    if (this.inquiries.settle(chatId, condition)) return;
    const message = describeDecision({ conditions: looked }, text);
    await this.#dispatch({ chatId, ...message, answers: true, direct: true });
  }

  /** Takes a question away that the user doesn't want to answer. */
  dismiss(chatId: string, id: string): void {
    if (this.inquiries.of(chatId)?.id !== id) throw new UserError("approval-over", undefined, 409);
    this.inquiries.close(chatId);
    if (this.requests.get(chatId) && !this.#isOpen(chatId)) this.#report(chatId);
  }

  /** Suggests to allow the site together with others if that is worth it, where the user has asked for the work. */
  #suggest(chatId: string, site: string): void {
    const { askedBy, askerGone } = this.requests.get(chatId) ?? {};
    const place = askedBy && !askerGone ? this.#whereNow(askedBy.chatId) : chatId;
    if (this.offers.look(place, site)) this.#chats.get(place)?.showJudged();
  }

  /** The user allows sites together, or not, as a conversation has suggested. */
  answerOffer(chatId: string, answer: NonNullable<Offer["answer"]>): void {
    if (!this.offers.answer(chatId, answer)) throw new UserError("approval-over", undefined, 409);
    this.#chats.get(chatId)?.showJudged();
  }

  /** Allows once what the judge has stopped, and has the work go on with it. */
  async allowStopped(chatId: string, { ids, text, from }: GoAhead): Promise<void> {
    const steps = this.judged.allow(chatId, ids);
    if (!steps) throw new UserError("approval-over", undefined, 409);
    this.#chats.get(chatId)?.showJudged();
    const message = describeGoAhead(steps, text);
    if (from) await this.reply(chatId, { ...message, from });
    else await this.#dispatch({ chatId, ...message, direct: true });
  }

  /** Ends the reply in progress, or one that a usage limit holds back. Messages that wait for it go next. */
  async stopReply(chatId: string): Promise<void> {
    const held = this.#dispatcher.waiting(chatId).find(({ resumesAt }) => resumesAt);
    if (held) this.takeBack(chatId, held.id);
    else await this.#interrupt(chatId);
  }

  /** Ends the reply in progress and the work of those who help with it. */
  async #interrupt(chatId: string): Promise<void> {
    const helpers = this.requests.helpersOf(chatId).filter((id) => this.#isOpen(id));
    for (const id of helpers) this.requests.set(id, { ...this.requests.get(id)!, followUp: undefined });
    const isWaiting = helpers.length > 0 && !this.#isOpen(chatId);
    await this.#dispatcher.interrupt(chatId);
    await Promise.all(helpers.map((id) => this.stopRequest(id)));
    if (isWaiting) this.#settle(chatId, { stopped: true });
  }

  /** Goes on with a reply although the usage limit may not be over. */
  retry(chatId: string): void {
    this.#dispatcher.retry(chatId);
  }

  #mayResume(chatId: string): boolean {
    const project = this.projects.of(chatId);
    return this.projects.list().find(({ id }) => id === project)?.resumeAfterLimit ?? true;
  }

  /** Takes back what waits, or only one message. Returns false if it is on its way already. */
  takeBack(chatId: string, messageId?: string): boolean {
    const taken = this.#dispatcher.waiting(chatId).filter(({ id }) => !messageId || id === messageId);
    const found = this.#dispatcher.cancel(chatId, messageId);
    // It may have asked experts before a usage limit broke it off.
    for (const { id, parts } of taken) {
      this.#dropFollowUp(id);
      this.lineNotes.takeBack(chatId, parts);
    }
    if (taken.some(({ feedback }) => feedback)) this.pullRequests.reopen(chatId);
    if (found) this.#dispatcher.next();
    const record = this.requests.get(chatId);
    if (!found || !record) return found;
    const { replies } = record;
    const sent = replies?.sent.filter(({ text }) => !taken.some((message) => message.text === text)) ?? [];
    this.requests.set(chatId, { ...record, replies: sent.length > 0 ? { ...replies!, sent } : undefined });
    if (!this.#isOpen(chatId)) this.#giveUp(chatId);
    return found;
  }

  /** Asks an expert on behalf of tsukibito, or of whoever is in charge of a request. They hear of the result later. */
  async askExpert({ apart, ...task }: ExpertTask, origin: RequestOrigin): Promise<string> {
    const { expert = null, title } = task;
    const asker = this.#chats.get(origin.chatId)!.state;
    const current = this.#dispatcher.current(origin.chatId);
    const helps = !apart && this.requests.get(origin.chatId) !== undefined;
    const request = task.request === undefined ? undefined : this.requests.idOf(task.request);
    const project = this.#projectFor(origin.chatId, request, task.project);
    if (apart) this.#checkApart(origin.chatId);
    if (helps) this.#checkHelp(expert, origin, request);
    this.#checkExpert(expert, project);
    const known = request === undefined ? undefined : this.requests.get(request);
    if (request !== undefined && known?.expert !== expert) {
      throw new Error(`There is no request ${request} ${expert ? `to "${expert}"` : "without an expert"}`);
    }
    if (known) this.#checkProject(request!, project);
    if (known) this.#checkThread(request!, helps ? origin.chatId : undefined);
    const named = task.files && (await Promise.all(task.files.map((name) => this.takeFile(origin.chatId, name))));
    const files = named?.map(({ file }) => file) ?? current?.attachments ?? [];
    const wanted = task.model === undefined ? undefined : findModel((await this.models()).options, task.model, asker.model!);
    const { model, effort } = known
      ? await this.#changedChoice(request!, wanted?.id, task.effort)
      : await this.#choiceFor({ expert, project, near: asker.model!, model: wanted?.id, effort: task.effort });
    const id = request ?? this.#engine.newId(model!);
    const askedAt = new Date().toISOString();
    const record = this.requests.get(id) ?? { expert, title, askedBy: origin, apart, askedAt, done: false };
    const { maxTokens, byHand } = current ?? {};
    const limits = helps ? { maxTokens, byHand } : undefined;
    const followUp = task.follow_up || helps ? current?.id : undefined;
    this.#dropResult(id);
    if (!known && project !== undefined) this.projects.addChat(id, project);
    this.requests.set(id, {
      ...record,
      ...{ reportTo: origin.chatId, followUp, limits, told: undefined, done: false, problem: undefined },
    });
    // What goes wrong from here on is part of the result.
    const attachments = this.attachments.share(id, files);
    void this.#dispatch({ chatId: id, text: task.message, attachments, model, effort, ...limits }).catch(() => {});
    // Only what was named, because the model may have made it fit.
    const level = effort ?? (task.effort && "this model has only its own");
    const chosen = { model: wanted?.name, effort: wanted || task.effort ? level : undefined };
    return describeAsked(id, this.#dispatcher.isActive(id), files.map(({ name }) => name), chosen);
  }

  /** Where a request belongs that is asked for in a conversation. From outside of projects, tsukibito reaches all of them. */
  #projectFor(chatId: string, request: string | undefined, named: string | undefined): string | undefined {
    const own = this.projects.of(chatId);
    if (own !== undefined || this.requests.get(chatId)) return own;
    if (request !== undefined) return this.projects.of(request);
    return named ? find(this.projects.active(), named, "project").id : undefined;
  }

  /** Whether an expert can be asked in a project, or outside of any. null is tsukibito. Throws the reason if not. */
  #checkExpert(expert: string | null, project: string | undefined): void {
    if (expert === null) return;
    if (project !== undefined && !this.projects.includes(project, expert)) {
      const { experts } = this.projects.get(project);
      throw new Error(`"${expert}" is not in this project, but ${experts.join(", ")}. The user can add it at #project/${project}/settings`);
    }
    const experts = this.#expertsOf(project === undefined ? undefined : this.projects.get(project)).map(({ id }) => id);
    if (experts.includes(expert)) return;
    throw new Error(`There is no expert "${expert}". There are: ${experts.join(", ") || "none"}`);
  }

  /** Whether the user has asked for a request of its own in another one. Throws what to do instead. */
  #checkApart(chatId: string): void {
    if (!this.#isAsked(chatId)) {
      throw new Error("Only the user can have one begun, and they haven't asked for it. Suggest it in your answer");
    }
  }

  /** Whether the current reply is to a message of the user, and not to answers of experts or what the app has noticed */
  #isAsked(chatId: string): boolean {
    const current = this.#dispatcher.current(chatId);
    return !!current?.direct && !current.feedback && !current.goesOn;
  }

  /**
   * Changes the app as the user has said to tsukibito. Each change can be undone, or is confirmed first.
   * Whoever works on a request can only offer one, so all of theirs are confirmed. So is what tsukibito
   * wants without a message of the user.
   */
  async operate(chatId: string, steps: Step[]): Promise<{ text: string } & AppChanges> {
    const isRequest = this.requests.get(chatId) !== undefined;
    if (isRequest && steps.some(isPrivate)) {
      throw new Error("Only tsukibito can look at that for the user. You can use list_more, and list_projects without `to`");
    }
    const place = {
      project: this.projects.of(chatId),
      model: this.#chats.get(chatId)!.state.model!,
      offers: isRequest || !this.#isAsked(chatId),
    };
    // They don't know the id of their own request.
    const own = steps.map((step) => ({ ...step, to: step.to?.replace(/^this$|(?<=\/api\/chats\/)this\b/, chatId) }));
    const done = await this.appDesk.take(own, place, (changes) => this.confirm(chatId, { kind: "operation", ...changes }));
    if (!isRequest || done.edits.length + done.actions.length === 0) return done;
    // What a conversation can use is settled when a message is sent.
    if (!this.#willGoOn(chatId)) {
      await this.#dispatch({ chatId, text: "", goesOn: true, direct: true });
    }
    return { ...done, text: `${done.text}\nWhat this gives you is there with the next message, which the app sends when you end this reply. End it now with a sentence, without finish_request` };
  }

  /** Finds something of the app to show beside a conversation of tsukibito. It opens only if the user has asked to see it. */
  async show(chatId: string, { what, asked }: { what: string; asked: boolean }): Promise<Shown> {
    const project = this.projects.of(chatId);
    const isHere = (id?: string) => project === undefined || id === project;
    const found = await findShown(
      {
        chats: (await this.chats()).filter((chat) => chat.id !== chatId && isHere(chat.project)),
        projects: this.projects.list().filter(({ id, state }) => isHere(id) && (project !== undefined || state !== "archived")),
        outside: project === undefined ? this.projects.outside : null,
        filesOf: (id) => this.projects.files(id),
        sentTo: (id) => this.sentTo(id),
        tasks: this.#tasks.all,
        experts: this.experts,
      },
      what,
    );
    return { ...found, opens: asked && this.#isAsked(chatId) };
  }

  /** Whether the app has whoever works on a request go on with what it has changed for them */
  #willGoOn(chatId: string): boolean {
    return this.#dispatcher.waiting(chatId).some(({ goesOn }) => goesOn);
  }

  /** Whether whoever works on a request can ask an expert for a part of it. Throws the reason if not. */
  #checkHelp(expert: string | null, { chatId, callId }: RequestOrigin, request?: string): void {
    if (this.requests.threadOf(chatId)) throw new Error("Only whoever is in charge of the request can ask others");
    if (expert === null) throw new Error("Name an expert");
    // They may have worked on it before in another conversation, which has its own copies of repositories.
    if (request === undefined && expert === this.requests.get(chatId)!.expert) {
      throw new Error("That is your own field, so do it yourself");
    }
    const current = this.#dispatcher.current(chatId);
    if (current?.feedback && isAutomatic(current)) {
      throw new Error("The user hasn't asked for this, so you can't. Say in your answer what you need");
    }
    const { messages } = this.#chats.get(chatId)!.state;
    const last = messages.findLastIndex(({ role, automatic }) => role === "user" || (role === "feedback" && !automatic));
    const asked = messages.slice(last + 1).filter(({ role }) => role === "request");
    // Several calls can come at once.
    if (asked.findIndex(({ id }) => id === callId) >= MAX_HELP) {
      throw new Error(`You can ask others only ${MAX_HELP} times until the user writes again. Go on with what you have`);
    }
  }

  /** Whoever helps answers in the thread, so nobody else can have them go on. Throws what to do instead. */
  #checkThread(request: string, thread: string | undefined): void {
    const own = this.requests.threadOf(request);
    if (own === thread) return;
    if (own === undefined) throw new Error(`Request ${request} is not a part of this one. Make a new request without its id`);
    const { expert } = this.requests.get(own)!;
    const place = `request ${own} ${expert ? `to "${expert}"` : "without an expert"}`;
    throw new Error(`Request ${request} is a part of ${place}. Continue that one`);
  }

  /**
   * An expert keeps to the rules of the project that a request belongs to, and its answer would go to
   * another one. Throws what to do instead.
   */
  #checkProject(request: string, project: string | undefined): void {
    const other = this.projects.of(request);
    if (other === project) return;
    const name = this.projects.list().find(({ id }) => id === other)?.name;
    const place = name === undefined ? "no project" : `the project "${name}"`;
    throw new Error(
      `Request ${request} belongs to ${place}, so it goes on only there. Make a new request without its id. Put what matters from the earlier one into the message, and when it was made`,
    );
  }

  /** Has an expert do a task of the user. `automatic` means that the user wasn't asked. */
  async doTask(id: string, expert: string, automatic: boolean): Promise<void> {
    if (automatic && !this.#daily.tasks.mayStart()) throw new UserError("task-not-begun", undefined, 409);
    const { title, source, project } = this.#tasks.get(id);
    const prepared = await this.#prepare({ expert, project: project ?? undefined });
    await this.leaveTask(id);
    this.#tasks.handOver(id, prepared.chatId);
    const text = source && source !== title ? `${title}\n\n${source}` : title;
    const maxTokens = automatic ? ("shared" as const) : undefined;
    this.#launch({ ...prepared, text, maxTokens }, { expert, title });
  }

  /** What the sandbox stops again and again. Empty if no expert works on the code of the app. */
  get improvements(): Improvement[] {
    const works = ({ id, problem }: Expert) =>
      !problem && this.experts.get(id).repositories.some(({ name }) => name.toLowerCase() === OWN_REPOSITORY);
    return this.#improvements.list(this.experts.list().find(works)?.id);
  }

  /** Answers a proposal to improve the app. To "ask", the expert gets the words that the user has seen. */
  async improve(id: string, answer: ProposalAnswer, { title, text }: { title: string; text: string }): Promise<void> {
    const found = this.improvements.find((one) => one.id === id);
    if (!found) throw new UserError("approval-over", undefined, 409);
    if (answer === "ask") await this.#ask(found.expert, null, { title, text });
    this.#improvements.answer(id, answer);
  }

  /** Repositories whose verification is worth another look, and why */
  get checkups(): Checkup[] {
    const experts = this.experts.list().flatMap(({ id, problem }) => (problem ? [] : id));
    const isOpen = (id: string) => this.projects.has(id) && this.projects.stateOf(id) === "active";
    return this.#checkups.list((expert, project) => {
      return experts.includes(expert) && (project === null || (isOpen(project) && this.projects.includes(project, expert)));
    });
  }

  /** Answers a proposal to look at the verification of a repository, as `improve` does. */
  async checkUp(place: string, answer: ProposalAnswer, wish: { title: string; text: string }): Promise<void> {
    const found = this.checkups.find((one) => one.place === place);
    if (!found) throw new UserError("approval-over", undefined, 409);
    if (answer === "ask") await this.#ask(found.expert, found.project, wish);
    this.#checkups.answer(place, answer);
  }

  /** Makes a request with words of the app that the user has agreed to. */
  async #ask(expert: string, project: string | null, { title, text }: { title: string; text: string }): Promise<void> {
    this.#launch({ ...(await this.#prepare({ expert, project: project ?? undefined })), text }, { expert, title });
  }

  /** Ends the work on a task, because the user needs no more of it. A result that is there stays. */
  async leaveTask(id: string): Promise<void> {
    const { help } = this.#tasks.get(id);
    if (!help || !this.requests.get(help.request)) return;
    if (this.#isInProgress(help.request)) await this.stopRequest(help.request);
    const record = this.requests.get(help.request)!;
    this.requests.set(help.request, { ...record, done: true, problem: undefined, unread: undefined });
    if (help.minutes === undefined) this.#tasks.takeBack(id);
  }

  /** Ends the work of an expert, also if it hasn't begun. */
  async stopRequest(id: string): Promise<void> {
    if (!this.requests.get(id)) throw new Error("No such request");
    this.inquiries.close(id);
    this.takeBack(id);
    await this.#interrupt(id);
  }

  /** The name of the model that a conversation uses. With "auto", what Copilot chose */
  #modelOf(chatId: string): string | undefined {
    const { model, usage } = this.#chats.get(chatId)?.state ?? {};
    const id = model === "auto" ? usage?.models.at(-1) : model;
    return id ? (azureModelId(id) ?? claudeModelId(id) ?? id) : undefined;
  }

  /** Lets the commands of a conversation start what is usual for the repository at `place`. Returns what still doesn't. */
  async openPrograms(chatId: string, directory: string, place: string): Promise<{ opened: string[]; problems: string[] }> {
    const known = this.solutions.programsFor(place);
    const { folders, programs, problems } = await this.programs.forRepository(directory, known);
    this.solutions.openedPrograms(chatId, place, known.filter((name) => programs.includes(name)));
    return { opened: await this.#chats.get(chatId)!.openPrograms(folders), problems };
  }

  /** A conversation that goes on after the app was closed has its copies, but nobody has tried their programs since. */
  async #openProgramsAgain(chat: Chat): Promise<void> {
    if (this.#ready.has(chat)) return;
    this.#ready.add(chat);
    for (const { directory, place } of this.#copiesFor(chat.id)) {
      const { folders } = await this.programs.forRepository(directory, this.solutions.programsFor(place));
      await chat.openPrograms(folders);
    }
  }

  /** Opens what the user has allowed for good in a repository, and returns the commands that may leave the sandbox. */
  async openAllowed(chatId: string, place: string): Promise<string[]> {
    await this.#chats.get(chatId)!.openFor(place);
    return this.permissions.commandsFor(place);
  }

  /** Asks whether a command may run in a copy, outside of a sandbox */
  async confirmCommand(chatId: string, directory: string, command: string): Promise<boolean> {
    const copies = this.#copiesOf(chatId, this.requests.get(chatId)!);
    return this.confirm(chatId, withRepository({ kind: "command", command: goTo(directory, command) }, copies));
  }

  /** The folders that were opened to the commands of a conversation so far */
  openedTo(chatId: string): string[] {
    return this.#chats.get(chatId)!.openedFolders;
  }

  /** See `Chat` */
  async askForAccess(chatId: string, wanted: Wanted, givenBy?: "user"): Promise<AccessAnswer> {
    const answer = await this.#chats.get(chatId)!.askForAccess(wanted, givenBy);
    // Then the expert has done what it could.
    if (answer.declined) this.unsolved.take(chatId);
    const { kind, target } = answer.granted?.access ?? {};
    if (target) this.testRuns.interrupt(chatId);
    if (target && (kind === "folder" || kind === "site")) this.solutions.opened(chatId, wanted.place, { kind, target });
    return answer;
  }

  /** Called when the user gets to see a change. What it shows about how the repository is verified stays on this computer. */
  async noteChange(chatId: string, repository: Repository, files: FileChange[], { needed, conditions }: Verification): Promise<void> {
    const place = placeOf(repository.address);
    const copies = this.#copiesFor(chatId);
    const change = { copy: copies.find((copy) => copy.place === place)!, copies, paths: pathsOf(files) };
    this.testRuns.propose(chatId, change);
    const { expert, workspace } = this.requests.get(chatId) ?? {};
    if (!needed || !expert || !workspace) return;
    const verified = conditions.filter((condition) => standingOf(condition) === "verified").length;
    this.#checkups.note({
      ...{ place, name: repository.name, chat: chatId, expert, project: this.projects.of(chatId) ?? null },
      ...this.testRuns.measure(chatId, change, ranFor(this, conditions).map(({ command }) => command)),
      standing: verified === 0 ? "untested" : verified < conditions.length ? "partly" : "passed",
      parts: newParts(files, await this.repositories.list(workspace, repository)),
    });
  }

  async #afterCommand(chatId: string, run: CommandRun): Promise<string | null> {
    const copies = this.#copiesFor(chatId);
    this.testRuns.note(chatId, run, copies);
    this.solutions.note(chatId, run, copies);
    this.unsolved.note(chatId, run, copies);
    this.#improvements.note(chatId, run, copies);
    const opened = run.sandboxed ? await this.#openProgramsOf(chatId, run) : null;
    return [this.#chats.get(chatId)?.takeSaid(), opened].filter(Boolean).join("\n") || null;
  }

  /** The tools of the app, which tell the model what the user has said when they refused something */
  #thatListen(tools: Tool[]): Tool[] {
    return tools.map((tool) => ({
      ...tool,
      run: async (input, call) => {
        const output = await tool.run(input, call);
        const said = this.#chats.get(call.chatId)?.takeSaid();
        if (!said) return output;
        const { text, ...others } = typeof output === "string" ? { text: output } : output;
        return { ...others, text: `${text}\n${said}` };
      },
    }));
  }

  /** Opens what a command was missing of a program. Tells the model to run it again then. */
  async #openProgramsOf(chatId: string, run: Failed): Promise<string | null> {
    const { folders, programs } = await this.programs.forCommand(run);
    const opened = (await this.#chats.get(chatId)?.openPrograms(folders)) ?? [];
    if (opened.length === 0) return null;
    this.testRuns.interrupt(chatId);
    const place = whereRun(run.command, this.#copiesFor(chatId))?.copy.place;
    if (place) this.solutions.openedPrograms(chatId, place, programs);
    return `<The sandbox hid ${opened.join(" and ")} from this command. It can read that now, so run it again>`;
  }

  /** Asks the user in a conversation and returns whether they agree. */
  async confirm(chatId: string, question: Question): Promise<boolean> {
    return this.#chats.get(chatId)!.confirm(question);
  }

  /** The same for a step in the browser. See `Chat` */
  confirmStep(chatId: string, question: Question): Promise<boolean> {
    return this.#chats.get(chatId)!.confirmStep(question);
  }

  /** Called when a conversation has changed a file of its project. */
  noteOwnChange(chatId: string, file: string): void {
    const chat = this.#chats.get(chatId);
    if (chat) this.#news.get(chat)?.knows(file, this.#filesFor(chatId));
  }

  /** Notes what an expert reads and writes of its own knowledge. */
  #noteAction(chatId: string, action: Action): void {
    const { expert } = this.requests.get(chatId) ?? {};
    if (!expert || (action.kind !== "read" && action.kind !== "write")) return;
    const { directory } = this.experts.get(expert);
    for (const path of action.kind === "read" ? [action.path] : action.paths) {
      const file = noteAt(directory, path);
      if (file) this.notes[action.kind](chatId, this.#replyOf(chatId), { expert, directory, file });
    }
  }

  /** Notes that tsukibito or the review agent has read what an expert knows. `file` is relative to its knowledge. */
  noteUse(chatId: string, expert: string, file: string): void {
    const { directory } = this.experts.get(expert);
    const note = noteAt(directory, join("knowledge", file));
    if (note) this.notes.read(chatId, this.#replyOf(chatId), { expert, directory, file: note });
  }

  /** Which reply is in progress in a conversation, or was last. See `countReplies` */
  #replyOf(chatId: string): number {
    return countReplies(this.#chats.get(chatId)?.state.messages ?? []);
  }

  /** Whether a conversation may read a file. Throws the reason if not. */
  async checkReading(chatId: string, path: string): Promise<void> {
    const verdict = await this.#chats.get(chatId)!.review({ kind: "read", path });
    if (!verdict.allowed) throw new Error(verdict.reason);
  }

  /** What is in progress in a project breaks off when it is paused, and goes on afterwards. */
  async setProjectState(id: string, state: ProjectState): Promise<void> {
    if (state === "active") {
      if (this.projects.stateOf(id) !== "active") await this.triggers.skip(id);
      this.projects.setState(id, state);
      return this.goOn();
    }
    this.projects.setState(id, state);
    await this.#breakOff(this.projects.chatsOf(id));
  }

  /** About how many tokens a project adds to each conversation and request */
  shareOf(id: string): ProjectShare {
    const project = this.projects.get(id);
    return shareOf(project, this.projects.files(id), projectTools(this, project));
  }

  /** Closes tsukibito's conversations in a project and has it go on with its replies. */
  async restart(project: string): Promise<void> {
    const own = this.projects.chatsOf(project).filter((id) => !this.requests.get(id));
    await this.#breakOff(own);
    // Those without a reply in progress open again with their next message, or when someone looks.
    await Promise.all(
      own.map(async (id) => {
        const chat = this.#chats.get(id);
        if (chat && !this.#dispatcher.isActive(id)) await this.#close(id, chat);
      }),
    );
  }

  /**
   * Moves a conversation into a project, or out of one with null, together with the requests that
   * were made in it. It works as one of the project from the next message on.
   */
  async move(id: string, project: string | null): Promise<void> {
    if (!(await this.open(id))) throw new UserError("chat-not-found", undefined, 404);
    const parts = this.#withTopic(id);
    const askedIn = (chat: string) => this.requests.all.flatMap(([each, { askedBy }]) => (askedBy?.chatId === chat ? each : []));
    const moved = [...parts];
    // What was asked in a request that was asked for here is added in its turn.
    for (const each of moved) moved.push(...askedIn(each));
    for (const each of project === null ? [] : moved) {
      const { expert = null } = this.requests.get(each) ?? {};
      if (expert !== null && !this.projects.includes(project!, expert)) {
        throw new UserError("expert-not-in-project", this.experts.get(expert).name);
      }
    }
    const left = project === null ? [] : parts.filter((each) => this.ongoing.remove(each));
    for (const each of left) this.#bringAlong(each, askedIn(each));
    this.projects.assign(moved, project);
    this.usage.move(moved, project ?? undefined);
    await this.#breakOff(moved.filter((each) => this.projects.isPaused(each)));
    this.goOn();
  }

  /** All parts of a day or a topic of the ongoing conversation, which are one for the user, or any other conversation */
  #withTopic(id: string): string[] {
    const parts = this.ongoing.topicOf(id).map((part) => part.id);
    return parts.length > 0 ? parts : [id];
  }

  /** Has requests report to a conversation that leaves the ongoing one, if they were made there, and the others not. */
  #bringAlong(id: string, asked: string[]): void {
    const { last } = this.ongoing;
    if (last) this.#passOn(id, last.id);
    for (const each of asked) {
      const isKnown = this.#dropResult(each);
      const { reportTo, replies, ...record } = this.requests.get(each)!;
      const next = { reportTo: reportTo && id, replies: replies && { ...replies, chatId: id } };
      this.requests.set(each, { ...record, ...next });
      if (isKnown) this.#report(each);
    }
  }

  /** What was asked elsewhere in the ongoing conversation is still reported there once a part of it is deleted. */
  #leaveOut(id: string): void {
    const { last } = this.ongoing;
    if (!last) return;
    this.inquiries.close(id);
    this.#passOn(id, last.id);
    for (const [each, { askedBy }] of this.requests.all) if (askedBy?.chatId === id) this.#dropResult(each);
  }

  /** What is in progress breaks off when automatic work is stopped, and goes on afterwards. */
  async pauseAutomaticWork(paused: boolean): Promise<void> {
    await this.triggers.pause(paused);
    if (!paused) return this.goOn();
    const stopped = this.requests.all.flatMap(([id]) => {
      const message = this.#dispatcher.current(id);
      return message && this.#isStopped(message) ? id : [];
    });
    await this.#breakOff(stopped);
  }

  /** Whether a message waits until the user allows automatic work again */
  #isStopped(message: Outgoing): boolean {
    return this.triggers.paused && isAutomatic(message) && !message.byHand;
  }

  /** Interrupts replies that have to wait now. */
  async #breakOff(chatIds: string[]): Promise<void> {
    const active = chatIds.filter((chatId) => this.#dispatcher.isActive(chatId));
    await Promise.all(
      active.map(async (chatId) => {
        const chat = this.#chats.get(chatId);
        // Closes it first, because the next message to it may go out at once and has to open it again.
        const closed = chat && this.#close(chatId, chat);
        this.#dispatcher.suspend(chatId);
        await closed;
      }),
    );
  }

  /** Deletes a project with its conversations and its automatic work. What it only names stays. */
  async deleteProject(id: string): Promise<void> {
    this.triggers.deleteOf(id);
    // tsukibito may still ask someone until its conversation is gone.
    for (let chats = this.projects.chatsOf(id); chats[0]; chats = this.projects.chatsOf(id)) {
      await this.delete(chats[0]);
    }
    await this.projects.delete(id);
  }

  /** Deletes a conversation for good, including what is saved. */
  async delete(id: string): Promise<void> {
    for (const each of this.#withTopic(id)) await this.#delete(each);
  }

  async #delete(id: string): Promise<void> {
    // Whoever has asked for it goes on without it.
    if (this.requests.threadOf(id)) await this.stopRequest(id);
    await this.#closing.get(id);
    while (this.#dropResult(id));
    this.#wentOn.delete(id);
    const wasPart = this.ongoing.remove(id);
    if (wasPart) this.#leaveOut(id);
    this.#dispatcher.forget(id);
    for (const helper of this.requests.helpersOf(id)) await this.delete(helper);
    const chat = this.#chats.get(id) ?? (await this.#opening.get(id));
    this.#chats.delete(id);
    await Promise.all([chat?.close(), this.browsers?.close(id)]);
    await this.#engine.delete(id);
    await this.#copyWatch.forget(id);
    const { workspace } = this.requests.get(id) ?? {};
    if (workspace) await this.repositories.remove(workspace);
    const task = this.#tasks.ofRequest(id);
    if (task && !task.doneAt) this.#tasks.takeBack(task.id);
    this.requests.delete(id);
    this.inquiries.close(id);
    this.pullRequests.forget(id);
    this.reviews.forget(id);
    this.projects.forgetChat(id);
    this.graphs.delete(id);
    this.pictures.delete(id);
    this.evidence.delete(id);
    this.attachments.forget(id);
    this.answers.delete(id);
    this.permissions.forget(id);
    this.testRuns.forget(id);
    this.conditions.forget(id);
    this.lineNotes.forget(id);
    this.solutions.forgetChat(id);
    this.unsolved.take(id);
    this.judged.forget(id);
    this.notes.forget(id);
    this.replyUsage.forget(id);
    this.secrets.forget(id);
    for (const [each, record] of this.requests.all) {
      const isOwn = record.askedBy?.chatId === id;
      if (isOwn) this.requests.set(each, { ...record, askerGone: true });
      if (record.reportTo === id || (isOwn && wasPart)) {
        this.requests.set(each, { ...this.requests.get(each)!, reportTo: undefined, replies: undefined });
      }
    }
  }

  async stop(): Promise<void> {
    this.#dispatcher.stop();
    clearInterval(this.#sweeper);
    this.triggers.stop();
    this.pullRequests.stop();
    this.reviewRequests.stop();
    await Promise.all([...this.#chats.values()].map((chat) => chat.close()));
    await this.#copyWatch.stop();
    await this.browsers?.stop();
    await this.#engine.stop();
  }

  /** Asks an expert without the user. Each run is a request of its own. */
  async #startTrigger(
    { id: trigger, expert, project, title, message, effort: wanted, maxTokens }: Parameters<TriggerStart>[0],
    files: string[],
    byHand: boolean,
  ): Promise<string> {
    const prepared = await this.#prepare({ expert, project, effort: wanted });
    const text = [message, files.join("\n")].filter(Boolean).join("\n\n");
    return this.#launch({ ...prepared, text, maxTokens, byHand }, { expert, title, trigger });
  }

  /** Finds out how an expert works if tsukibito hasn't asked it. */
  async #prepare({ expert, project, effort: wanted }: {
    expert: string;
    project?: string;
    effort?: Effort;
  }): Promise<Prepared> {
    if (project !== undefined && !this.projects.includes(project, expert)) {
      throw new UserError("expert-not-in-project", this.experts.get(expert).name);
    }
    const { model, effort } = await this.#choose(expert, project, wanted);
    const chatId = this.#engine.newId(model);
    if (project !== undefined) this.projects.addChat(chatId, project);
    return { chatId, model, effort };
  }

  /** The model and the effort for work that the user hasn't chosen them for */
  async #choose(
    expert: string | null,
    project?: string,
    wanted?: Effort,
  ): Promise<{ model: string; effort: Effort | null }> {
    const { options, problems } = await this.models();
    const usual = this.#usualFor(expert, project);
    const model = usual.model ?? options[0]?.id;
    if (!model) throw new UserError(problems[0]?.code ?? "no-model", problems[0]?.detail);
    return { model, effort: await this.#closestEffort(wanted ?? usual.effort, model) };
  }

  /** Begins a request. Returns its id. */
  #launch(
    { uploads = [], ...message }: Launch,
    about: Pick<RequestRecord, "expert" | "title" | "trigger" | "automatic" | "workspace">,
  ): string {
    const { chatId } = message;
    this.requests.set(chatId, { ...about, askedAt: new Date().toISOString(), done: false });
    // If it can't begin, the request says why.
    void this.#dispatch({ ...message, attachments: this.attachments.keep(chatId, uploads) }).catch(() => {});
    return chatId;
  }

  /** What an expert works with, or else what the project says about its requests */
  #usualFor(expert: string | null, project: string | undefined): ModelChoice {
    const usual = expert === null ? undefined : this.experts.get(expert).usual;
    const general = project === undefined ? undefined : this.projects.get(project);
    return {
      model: usual?.model ?? general?.model ?? null,
      effort: usual?.effort ?? general?.effort ?? this.#config.defaultEffort ?? null,
    };
  }

  /**
   * The model of a request for which nobody has said one. It is the one of the conversation, unless
   * that has it from its project, where it is only for tsukibito.
   */
  async #inherited(model: string, project: string | undefined): Promise<string> {
    if (project === undefined || this.projects.get(project).managerModel !== model) return model;
    return (await this.models()).options[0]?.id ?? model;
  }

  /** For a new request. `near` is the model of the conversation that makes it. */
  async #choiceFor({ expert, project, near, ...wanted }: {
    expert: string | null;
    project: string | undefined;
    near: string;
    model?: string;
    effort?: Effort;
  }): Promise<Changed> {
    const usual = this.#usualFor(expert, project);
    const model = wanted.model ?? usual.model ?? (await this.#inherited(near, project));
    return { model, effort: await this.#closestEffort(wanted.effort ?? usual.effort, model) };
  }

  /** For a request that goes on. What isn't named stays as it is. */
  async #changedChoice(chatId: string, model?: string, effort?: Effort): Promise<Changed> {
    if (!model && !effort) return {};
    const { state } = (await this.open(chatId)) ?? {};
    const current = state?.model ?? "";
    if (model && !canSwitch(current, model)) {
      throw new Error(`Request ${chatId} can't go on with that model. Make a new one without its id. Put what matters from the earlier one into the message`);
    }
    return { model, effort: await this.#closestEffort(effort ?? state?.effort ?? null, model ?? current) };
  }

  async #closestEffort(wanted: Effort | null, model: string): Promise<Effort | null> {
    if (!wanted) return null;
    const { options } = await this.models();
    return closestEffort(wanted, options.find(({ id }) => id === model)?.efforts ?? []);
  }

  /** Opens the conversation that a message goes to. A request is then not done any more. */
  async #openFor({ chatId, text, quote, parts, arrived }: Outgoing): Promise<Chat> {
    const chat = await this.open(chatId, true);
    if (!chat) throw new UserError("chat-not-found", undefined, 404);
    // What the user has replied to stays where they read it.
    if (!this.requests.get(chatId)?.replies) this.#dropResult(chatId);
    const record = this.requests.get(chatId);
    const isOpen = this.pullRequests.of(chatId).some(({ state }) => state === "open");
    if (record) this.requests.set(chatId, goOn(record, isOpen));
    if (record?.conditions) this.#chats.get(chatId)?.showConditions();
    if (record?.lineNotes) this.#chats.get(chatId)?.showLineNotes();
    if (!arrived) this.unsolved.take(chatId);
    // Results of experts and an interrupted reply don't change what the user can allow.
    if ((text || parts) && !arrived && !quote?.allowed) {
      const had = [this.judged.leave(chatId), this.offers.leave(chatId)];
      if (had.includes(true)) this.#chats.get(chatId)?.showJudged();
    }
    await this.#openProgramsAgain(chat);
    await chat.openAttached(this.attachments.foldersOf(chatId));
    return chat;
  }

  /** Called when a conversation has no reply in progress any more. */
  #ended({ id, chatId, direct, feedback, arrived }: Outgoing, { problem, stopped }: Ending): void {
    if (feedback && !arrived) this.pullRequests.reopen(chatId);
    if (stopped) this.#dropFollowUp(id);
    else this.#followUp(chatId, id);
    if (!this.requests.get(chatId)) {
      if (!stopped && !direct) this.#wentOn.set(chatId, { at: new Date().toISOString(), problem });
      return;
    }
    // As long as more messages wait for the expert, it isn't at the end.
    if (this.#isOpen(chatId)) return;
    if (!stopped && !problem && this.#isInProgress(chatId)) return this.#keepGist(chatId);
    this.#settle(chatId, { problem, stopped });
  }

  #keepGist(id: string): void {
    const chat = this.#chats.get(id);
    if (chat) this.requests.set(id, { ...this.requests.get(id)!, gist: gistOf(chat.state.messages) });
  }

  /** Called when nobody works on a request any more. */
  #settle(id: string, { problem, stopped }: Ending): void {
    this.#keepGist(id);
    const record = this.requests.get(id)!;
    const { done, askedBy } = record;
    const opened = !!this.#chats.get(id)?.watched;
    // What comes of a part is news only for whoever has asked for it.
    const isPart = this.requests.threadOf(id) !== undefined;
    const seen = opened || isPart || (askedBy && this.#chats.get(this.#whereNow(askedBy.chatId))?.watched);
    this.requests.set(id, {
      ...record,
      // Whoever has finished doesn't need more tokens.
      problem: done && LIMITS.has(problem?.code) ? undefined : problem,
      unread: (!stopped && !seen) || undefined,
      unopened: (!stopped && !opened && !isPart) || undefined,
      stopped: stopped || undefined,
      settledAt: new Date().toISOString(),
    });
    if (stopped) this.#giveUp(id);
    if (!stopped || record.replies) this.#report(id);
  }

  /**
   * Shows the result of a request in the conversation that has asked for it, which gets it with the
   * next message. That costs no reply.
   */
  #report(id: string): void {
    const record = this.requests.get(id)!;
    const { title = "", done, problem, reportTo: chatId, told, followUp, replies } = record;
    // Without a result, tsukibito is told once. What comes next is between the user and the expert.
    if (!chatId || (told && !done)) return;
    const inquiry = this.inquiries.of(id);
    // The conversation shows the card instead.
    if (inquiry && !replies && !problem) return;
    this.requests.set(id, { ...record, told: true, reportTo: done ? undefined : chatId, replies: undefined });
    const state = done ? "done" : problem ? "failed" : "waiting";
    const { before = [], messages: own = [] } = this.#chats.get(id)?.state ?? {};
    const messages = [...before, ...own];
    const answer = messages.findLast(({ role }) => role === "assistant");
    const text = (state !== "failed" && answer?.text) || "";
    const all = messages.flatMap(({ saved }) => saved ?? []);
    // The last version of each
    const files = all.filter(({ file }, at) => at === all.findLastIndex((other) => other.file === file));
    const last = this.#replyOf(id);
    const more = { ...(files.length > 0 && { files }), ...(last > 0 && { reply: last }) };
    // What the expert has written goes before what it has asked afterwards.
    const at = replies && inquiry && inquiry.askedAt > replies.at ? replies.at : new Date().toISOString();
    const results = this.#dispatcher.held(chatId)?.results ?? [];
    const result = { id, title, state, text, problem, replies: replies?.sent, at, ...more } as const;
    this.#dispatcher.hold(chatId, [...results, result]);
    if (followUp) this.#followUp(chatId, followUp);
  }

  /**
   * The expert goes on, so what it answered last is out of date. Returns whether tsukibito hadn't
   * heard of that yet.
   */
  #dropResult(id: string): boolean {
    for (const { chatId, results = [] } of this.#dispatcher.allHeld) {
      const last = results.findLast((result) => result.id === id);
      if (!last) continue;
      this.#dispatcher.hold(chatId, results.filter((result) => result !== last));
      const record = this.requests.get(id);
      const replies = last.replies && { chatId, sent: last.replies, at: last.at! };
      if (record) this.requests.set(id, { ...record, told: undefined, reportTo: chatId, replies });
      return true;
    }
    return false;
  }

  /** Lets whoever has asked go on without a request that the user or tsukibito has stopped. */
  #giveUp(id: string): void {
    const record = this.requests.get(id)!;
    const { reportTo, followUp } = record;
    this.requests.set(id, { ...record, followUp: undefined });
    if (!reportTo || !followUp) return;
    this.#followUp(reportTo, followUp);
    // Without any answer, whoever is in charge has nothing to go on with.
    if (this.requests.get(reportTo) && !this.#isInProgress(reportTo)) this.#settle(reportTo, { stopped: true });
  }

  /** What the asker wanted to do next was part of the reply that the user has stopped. */
  #dropFollowUp(message: string): void {
    for (const [id, record] of this.requests.all) {
      if (record.followUp === message) this.requests.set(id, { ...record, followUp: undefined });
    }
  }

  /**
   * Has whoever has asked go on once every result that they need for that is there. `followUp` is the
   * message that they were answering when they asked.
   */
  #followUp(chatId: string, followUp: string): void {
    // Until its reply is complete, it can ask more experts.
    if (this.#dispatcher.messages(chatId).some(({ id }) => id === followUp)) return;
    const asked = this.requests.all.filter(([, record]) => record.followUp === followUp);
    // Whoever is in charge of a thread also takes a question for an answer.
    const isThread = this.requests.get(chatId) !== undefined;
    if (asked.some(([id, { done, problem }]) => !done && !problem && !(isThread && !this.#isOpen(id)))) return;
    const results = this.#dispatcher.held(chatId)?.results ?? [];
    const [needed] = asked.filter(([each]) => results.some(({ id }) => id === each));
    if (needed) this.#dispatcher.release(chatId, needed[1].limits);
  }

  /** `along` means that the model gets what it can see at once with the message. */
  #describeFile(chatId: string, file: Attachment, along = false): AttachedFile {
    return {
      name: file.name,
      path: this.#chats.get(chatId)!.opensFiles ? this.attachments.pathOf(file) : undefined,
      toOpen: along && isShown(file) ? undefined : { bytes: file.size, tool: READ_ATTACHMENT },
    };
  }

  async #compose(message: Outgoing): Promise<{ text: string; files: ShownFile[] }> {
    const { id, chatId, text, answers, feedback, goesOn, attachments = [], arrived = false, results = [] } = message;
    const whole = results.map(({ text }) => text);
    const parts = shorten(whole, text ? ANSWERS_LENGTH : NEEDED_ANSWERS_LENGTH);
    const short = results.map((result, index) => {
      if (parts[index] === whole[index]) return result;
      const kept = this.answers.save(chatId, whole[index]!, `${id}-${index}`);
      return { ...result, text: parts[index]!, kept };
    });
    const open = this.requests.all.flatMap(([id, { title = "", reportTo }]) => {
      const asks = this.inquiries.of(id) !== undefined;
      return reportTo === chatId && (asks || this.#isOpen(id)) ? { id, title, asks } : [];
    });
    const changes = this.#news.get(this.#chats.get(chatId)!)!.tell(this.#filesFor(chatId));
    const about = goesOn ? goOnAfterChange() : feedback ? withFeedback(text, isAutomatic(message)) : withAbout(message, answers);
    const composed = withAttached(about, attachments.map((file) => this.#describeFile(chatId, file, true)));
    // Feedback has all of it already.
    const news = feedback ? [] : this.pullRequests.news(chatId);
    const earlier = this.#chats.get(chatId)!.state.messages.filter(isIncoming).length - Number(arrived);
    const handover = this.#handoverTo(chatId, earlier <= 0);
    const { recall, told } = earlier <= 0 ? await this.#recall(chatId) : {};
    // Whoever takes over hears of all of them.
    const changed = this.conditions.news(chatId);
    const conditions = handover ? null : changed;
    return {
      text: withReport(composed, { results: short, open, changes, feedback: news, handover, recall, told, conditions }),
      files: attachments.filter(isShown).map((file) => {
        return { name: file.name, mimeType: file.mimeType, data: this.attachments.read(file).toString("base64") };
      }),
    };
  }

  /** Shows the user all of the answers of which tsukibito has got a part. */
  #complete(chatId: string, message: Message): Message {
    const results = message.results?.map(({ kept, ...result }) => {
      const text = kept === undefined ? null : this.answers.read(chatId, kept);
      return text === null ? result : { ...result, text };
    });
    return results ? { ...message, results } : message;
  }

  /** What a conversation is for. Only what surely comes from the user counts as their words. */
  async #orderOf(id: string): Promise<Order> {
    const written = await this.#incoming(id);
    const request = this.requests.get(id);
    if (!request) return { user: written, passedOn: [] };
    const { askedBy, trigger } = request;
    // What whoever works on a request has written isn't from the user.
    const above = askedBy && this.requests.get(askedBy.chatId) ? await this.#orderOf(askedBy.chatId) : undefined;
    // The user has set it up or agreed to it.
    const setUp = trigger === undefined ? undefined : this.triggers.messageOf(trigger);
    // An SDK doesn't keep who a message came from, so earlier ones could be from anyone.
    const current = this.#dispatcher.current(id);
    const isSaid = current?.direct && !current.feedback && !current.quote?.allowed;
    const direct = isSaid ? writtenIn(current) : [];
    const before = wordsIn(this.#chats.get(id)?.state.before ?? []);
    return {
      user: [
        ...(above ? above.user : askedBy ? await this.#incoming(askedBy.chatId) : []),
        ...(setUp ? [setUp] : []),
        ...direct,
      ],
      passedOn: [...(above?.passedOn ?? []), ...before, ...written.filter((text) => !direct.includes(text))],
    };
  }

  /**
   * The messages that the agent of a conversation has got, without the reports of the app. With
   * "I allow this", the user means one step, which the judge could take for another.
   */
  async #incoming(id: string): Promise<string[]> {
    // The user may have deleted it.
    const read = () => this.#engine.read(id).catch(() => []);
    return wordsIn(this.#chats.get(id)?.state.messages ?? (await read()));
  }

  /** What is kept in the project of a conversation */
  #filesFor(chatId: string): ProjectFile[] {
    const project = this.projects.of(chatId);
    return project === undefined ? [] : this.projects.files(project);
  }

  /** Whoever goes on may change what the user has agreed to merge. */
  #dispatch(message: Parameters<Dispatcher["add"]>[0]): Promise<void> {
    this.pullRequests.hold(message.chatId);
    return this.#dispatcher.add(message);
  }

  /** Whether the expert works on a request, or will */
  #isOpen(id: string): boolean {
    return this.#dispatcher.messages(id).some(({ held }) => !held);
  }

  /** Whether anybody works on a request, or will */
  #isInProgress(id: string): boolean {
    return this.requests.withHelpers(id).some((each) => this.#isOpen(each));
  }

  #showQueue(chatId: string): void {
    const current = this.#dispatcher.current(chatId);
    const queue = this.#dispatcher.messages(chatId).flatMap((message): Message[] => {
      const { id, text, quote, parts, feedback, attachments = [], results, arrived, direct } = message;
      if (arrived) return [];
      // What the user has just sent appears when the model has it.
      const isSending = direct && id === current?.id;
      if (feedback) return isSending ? [] : [{ id, role: "feedback", text, automatic: isAutomatic(message) }];
      return [
        ...(results ? [{ id: `${id}-results`, role: "report" as const, text: "", results }] : []),
        ...((text || parts) && !isSending
          ? [{ id, role: "user" as const, text, quote, parts, files: attachments.map(({ name }) => name) }]
          : []),
      ];
    });
    this.#chats.get(chatId)?.showQueue(queue, this.#dispatcher.resumesAt(chatId) ?? null);
  }

  async #resume(id: string): Promise<Chat | undefined> {
    const before = await this.#before(id);
    const saved = this.requests.get(id);
    const request = saved && this.#withWorkspace(id, saved);
    if (request !== saved) this.requests.set(id, request!);
    const { role, ...opening } = this.#roleFor(id, request);
    const session = await this.#engine.resume(id, role);
    if (session) return this.#openChat(session, { ...opening, before });
    // It may not have begun yet, because it waits in line or the user hasn't said anything since the last one.
    // What it was given beforehand names no model.
    const first = this.#dispatcher.messages(id).find((message) => message.model);
    const model = first?.model ?? request?.model;
    return model ? this.#begin(id, model, request) : undefined;
  }

  async #begin(id: string, model: string, given?: RequestRecord): Promise<Chat> {
    const before = await this.#before(id);
    const request = given && this.#withWorkspace(id, given);
    const { role, ...opening } = this.#roleFor(id, request);
    const session = await this.#engine.create(id, role, model);
    // What is known of it may have changed in the meantime.
    if (request) this.requests.set(id, { ...request, ...this.requests.get(id) });
    return this.#openChat(session, { ...opening, before });
  }

  #openChat(session: Session, { files, ...opening }: Omit<Opening, "role"> & { before: Message[] }): Chat {
    const { id } = session;
    const news = new ProjectNews(files);
    const chat = new Chat(session, {
      ...opening,
      home: this.#home,
      permissions: this.permissions,
      secrets: this.secrets,
      judged: this.judged,
      conditions: this.conditions,
      lineNotes: this.lineNotes,
      judge: this.judge,
      offers: this.offers,
      onOpened: (site) => this.#suggest(id, site),
      complete: (message) => this.#complete(id, message),
      onEvent: (event, chat) => {
        if (event.type === "used") {
          this.#count(event, { id, model: chat.state.model!, automatic: chat.automatic });
          this.replyUsage.add(id, countReplies(chat.state.messages), event.usage);
          const { input, output } = event.usage;
          // Claude tells what a reply cost without any tokens.
          if (input > 0) this.ongoing.note(id, input + output);
        }
        if (event.type === "message" && isIncoming(event.message)) news.told();
        if (event.type === "finished") this.browsers?.rest(id);
        // A command in the background can write until the end.
        const wrote = event.type === "finished" || (event.type === "activity" && event.wrote);
        if (wrote && chat.watched) this.#copyWatch.look(id);
        // Before the result goes to whoever has asked
        if (event.type === "finished") this.notes.settle(id);
        this.#dispatcher.notice(chat, event);
      },
    });
    // It goes on while the conversation is closed.
    chat.showBrowser(this.browsers?.viewOf(id) ?? null);
    this.#chats.set(id, chat);
    this.#news.set(chat, news);
    this.#showQueue(id);
    return chat;
  }

  #count(
    { usage: { models, ...usage }, plan }: Extract<ChatEvent, { type: "used" }>,
    { id, model, automatic, project = this.projects.of(id) }: { id: string; model: string; automatic: boolean; project?: string },
  ): void {
    const { maxTokens, feedback } = this.#dispatcher.current(id) ?? {};
    const thread = this.requests.threadOf(id) ?? id;
    const onComments = automatic && feedback;
    this.usage.add({
      ...usage,
      // Azure OpenAI reports the name of the deployment, and "auto" what Copilot chose.
      model: azureModelId(model) ?? models[0]!,
      provider: providerOf(model),
      plan,
      chatId: id,
      expert: this.requests.get(id)?.expert ?? null,
      project,
      automatic,
      ...(onComments && { onComments }),
    });
    if (maxTokens === undefined) return;
    if (maxTokens === "shared") {
      const kind = onComments ? "comments" : this.reviews.has(id) ? "reviews" : "tasks";
      const limit = this.#daily[kind].usedUp();
      const code = ({ comments: "comment-limit", reviews: "review-limit", tasks: "task-limit" } as const)[kind];
      if (limit !== null) this.#cutOff(id, { code, detail: String(limit) });
    } else if (this.usage.total(this.requests.withHelpers(thread)) >= maxTokens) {
      this.#cutOff(id, { code: "token-limit", detail: String(maxTokens) });
    }
  }

  /** Stops a reply that has used up its tokens. */
  #cutOff(id: string, problem: Problem): void {
    // If that fails and the reply goes on, its next use of tokens leads here again.
    this.#dispatcher.interrupt(id, problem).catch(() => {});
  }

  /** An expert can get its first repository after a request has begun. */
  #withWorkspace(chatId: string, request: RequestRecord): RequestRecord {
    const { expert, project } = this.#basisOf(chatId, request);
    if (request.workspace || repositoriesOf(expert, project).length === 0) return request;
    return { ...request, workspace: randomUUID().slice(0, 8) };
  }

  /** What the user has set up for a conversation */
  #basisOf(chatId: string, request?: RequestRecord): { expert?: ExpertProfile; project?: ProjectProfile } {
    const project = this.projects.of(chatId);
    return {
      expert: request?.expert ? this.experts.get(request.expert) : undefined,
      project: project === undefined ? undefined : this.projects.get(project),
    };
  }

  /** Built each time a conversation opens, so that changes in the folder take effect. */
  #roleFor(chatId: string, request?: RequestRecord): Opening {
    if (this.reviews.has(chatId)) return this.#reviewerRole(chatId);
    const { instructions: extraInstructions } = this.#config;
    const { expert, project } = this.#basisOf(chatId, request);
    const files = this.#filesFor(chatId);
    if (!request) {
      const hasCode = this.#knownRepositories().length > 0;
      const experts = this.#expertsOf(project);
      return {
        role: {
          directory: null,
          writable: [],
          workspace: null,
          instructions: managerInstructions(experts, Object.keys(this.#mcpServers), { hasCode, project, files }),
          extraInstructions,
          tools: this.#thatListen(managerTools(this, hasCode, project)),
          mcpServers: this.#mcpServers,
        },
        access: { directory: null, writable: [], folders: [], closed: [], workspace: null },
        ...nothingOpened(),
        basis: { project },
        files,
      };
    }

    // Outside of a project, tsukibito has no files.
    const directory = expert?.directory ?? project?.directory ?? null;
    const writable = expert ? KNOWLEDGE_FOLDERS : [];
    const repositories = repositoriesOf(expert, project);
    const folders = this.#foldersOf(chatId, expert, project);
    const attached = this.attachments.foldersOf(chatId);
    const { hidden, open, closed } = this.#homeFolder;
    const { workspace: id, trigger } = request;
    const workspace = id === undefined ? null : this.repositories.workspace(id);
    const allowed = Object.entries(this.#mcpServers).filter(
      ([name]) => expert?.mcpServers?.includes(name) ?? true,
    );
    const thread = this.requests.threadOf(chatId);
    const asker = thread === undefined ? undefined : this.requests.get(thread)!.expert;
    const place = {
      ...{ expert, repositories, project, task: this.#tasks.ofRequest(chatId) },
      // Whoever helps can't ask others, or nobody would see what a question costs.
      others: project && thread === undefined ? this.#expertsOf(project).filter(({ id }) => id !== expert?.id) : [],
      asker: asker === undefined ? undefined : this.#nameOf(asker),
    };
    const programs = [...this.programs.folders];
    const copies = () => this.#copiesOf(chatId, request);
    const opened = this.#openedFor(chatId, copies());
    const targets = (kind: AllowedKind) => opened.flatMap((one) => (one.kind === kind ? one.target : []));
    const commands = workspace === null ? null : {
      directory: workspace,
      readable: [
        directory ?? [],
        folders.flatMap((folder) => without(closed, folder)),
        attached,
        open,
        repositories.map((one) => this.repositories.store(one)),
      ].flat(),
      opened: [...programs, ...targets("folder")],
      sites: targets("connection"),
      hidden,
      closed,
    };
    return {
      role: {
        directory,
        writable,
        workspace: commands,
        instructions: requestInstructions({
          ...place,
          files,
          automatic: trigger !== undefined,
          triesWebApps: this.browsers !== null,
        }),
        extraInstructions,
        tools: this.#thatListen(
          requestTools(this, { ...place, workspace: commands ? { ...commands, id: id! } : undefined }),
        ),
        mcpServers: Object.fromEntries(allowed),
      },
      // What its commands can read is open to its other tools, too.
      access: {
        ...{ directory, writable, closed, workspace },
        folders: [...folders, ...attached, ...(workspace === null ? [] : [...this.#open, ...targets("folder")])],
      },
      ...{ programs, opened, copies },
      basis: { folders, project },
      files,
    };
  }

  /** Those that can be asked in a project, or outside of any */
  #expertsOf(project?: ProjectProfile): Expert[] {
    const experts = this.experts.list().filter(({ problem }) => !problem);
    return project?.experts.length ? experts.filter(({ id }) => project.experts.includes(id)) : experts;
  }

  /** What agents call an expert, or tsukibito */
  #nameOf(expert: string | null): string {
    return this.experts.list().find(({ id }) => id === expert)?.name ?? expert ?? "tsukibito";
  }

  /**
   * The review agent reads what others have written, which could try to give it orders. So it gets
   * no MCP servers, and nothing of the user but what the experts have noted down.
   */
  #reviewerRole(chatId: string): Opening {
    const { repository, workspace } = this.reviews.placeOf(chatId);
    const directory = this.repositories.workspace(workspace);
    const readable = [this.repositories.store(repository)];
    const { closed } = this.#homeFolder;
    const programs = [...this.programs.folders];
    return {
      role: {
        directory,
        writable: [],
        workspace: { directory, readable, opened: programs, sites: [], hidden: [homedir(), this.#home], closed },
        instructions: reviewInstructions(),
        extraInstructions: this.#config.instructions,
        tools: this.#thatListen(reviewerTools(this)),
        mcpServers: {},
      },
      access: { directory, writable: [], folders: [], closed, workspace: directory, foreign: true },
      ...nothingOpened(),
      programs,
      basis: { folders: [], project: undefined },
      files: this.#filesFor(chatId),
    };
  }

  /** The copies that a request has at the moment */
  #copiesFor(chatId: string): OpenCopy[] {
    const request = this.requests.get(chatId);
    return request ? this.#copiesOf(chatId, request) : [];
  }

  /** The folders of the copies that a conversation speaks of: its own first, then those of the requests made there */
  copiesNear(chatId: string): string[] {
    const made = this.requests.all.filter(([, { askedBy }]) => askedBy?.chatId === chatId).map(([id]) => id);
    return [chatId, ...made.reverse()].flatMap((id) => this.#copiesFor(id).map(({ directory }) => directory));
  }

  /**
   * What is different in them from what was published last. What was seen of the conditions of the
   * request before a change doesn't count from then on.
   */
  async compareCopies(chatId: string): Promise<ComparedCopy[]> {
    const request = this.requests.get(chatId);
    if (!request) return [];
    const compared = await Promise.all(
      this.#copiesOf(chatId, request).map(async ({ name }) => {
        const found = await this.repositories.changedFiles(request.workspace!, this.#repositoryOf(chatId, name));
        return found ? [{ repository: name, ...found }] : [];
      }),
    );
    const copies = compared.flat();
    this.conditions.compare(chatId, copies);
    return copies;
  }

  /** What the app has seen of the commands that show whether something holds. `copies` are those of the request as they are now */
  findRuns(chatId: string, named: string[], copies: ComparedCopy[]): { found: ReturnType<TestRuns["find"]>; changedAt: number } {
    const open = this.#copiesFor(chatId);
    const changes = copies.flatMap(({ repository, files }) => {
      const copy = open.find(({ name }) => name === repository);
      return copy ? [{ copy, copies: open, paths: pathsOf(files) }] : [];
    });
    return { found: this.testRuns.find(chatId, named, changes), changedAt: this.testRuns.lastChange(chatId, changes) };
  }

  /** Whether the user has said in an earlier request that they want something verified in this way */
  isUsersWay(chatId: string, how: string): boolean {
    return this.knownWays.isUsersWay(this.#copiesFor(chatId).map(({ place }) => place), how);
  }

  /** A file of a copy before and after its change. null if it can't be shown */
  readTexts(chatId: string, repository: string, texts: ChangedText, withoutSpaces: boolean) {
    return this.repositories.readTexts(this.#repositoryOf(chatId, repository), texts, withoutSpaces);
  }

  /** The repository of a conversation that has this name */
  #repositoryOf(chatId: string, name: string): Repository {
    const { expert, project } = this.#basisOf(chatId, this.requests.get(chatId));
    const repository = repositoriesOf(expert, project).find((one) => one.name === name);
    if (!repository) throw new UserError("chat-not-found", undefined, 404);
    return repository;
  }

  #copiesOf(chatId: string, request: RequestRecord): OpenCopy[] {
    if (request.workspace === undefined) return [];
    const { expert, project } = this.#basisOf(chatId, request);
    const folder = this.repositories.workspace(request.workspace);
    return repositoriesOf(expert, project).flatMap(({ name, address }) => {
      const directory = join(folder, name);
      return existsSync(directory) ? { name, place: placeOf(address), directory } : [];
    });
  }

  /** What the user has opened for the commands of a conversation, and still wants to be open */
  #openedFor(chatId: string, copies: OpenCopy[]): Target[] {
    const { closed } = this.#homeFolder;
    return this.permissions
      .openedFor(chatId, copies.map(({ place }) => place))
      .filter(({ kind, target }) => kind !== "folder" || whyClosed(target, [...closed, this.#home]) === null);
  }

  /** The standards, and the repositories to choose from for them */
  viewStandards(): StandardsView {
    const known = [
      ...this.#knownRepositories(),
      ...this.reviews.repositories.map((address) => toRepository(address, "")),
    ].filter(({ address }) => webPlace(address));
    const repositories = known.filter(({ address }, index) => {
      return known.findIndex((other) => isSameOnWeb(other.address, address)) === index;
    });
    return { standards: this.standards.list(), repositories };
  }

  /** The code that experts and projects name */
  #knownRepositories(): Repository[] {
    return [this.experts, this.projects].flatMap((all) =>
      all.list().flatMap(({ id, problem }) => (problem ? [] : all.get(id).repositories)),
    );
  }

  /** The title and conclusion of a request, which are not part of the messages */
  #label(id: string): string {
    const { title = "", conclusion = "" } = this.requests.get(id) ?? {};
    return `${title} ${conclusion}`;
  }

  /** Requests that an SDK doesn't know, because they have just been sent, wait in line or for the user, or could not begin */
  #notBegun(begun: ChatSummary[], query: string): ChatSummary[] {
    const known = new Set(begun.map(({ id }) => id));
    const words = wordsOf(query);
    return this.requests.all.flatMap(([id, { askedAt, problem, former, ...record }]) => {
      if (known.has(id)) return [];
      const [first] = this.#dispatcher.messages(id);
      const at = askedAt ?? first?.at;
      if (!at || !(problem || former || this.#isOpen(id))) return [];
      const { text = "", attachments = [] } = first ?? {};
      const title = record.title ?? this.secrets.withoutSecrets(text || attachments.map(({ name }) => name).join(", "));
      if (!words.every((word) => normalize(title).includes(word))) return [];
      return { id, title, updatedAt: at, startedAt: at };
    });
  }

  #progress(id: string, record: RequestRecord): ExpertRequest {
    const { expert, askedBy, apart, trigger, automatic, conclusion } = record;
    const { problem, unread, unopened, tidied, stopped, replies } = record;
    const { approvals = [], activity, messages } = this.#chats.get(id)?.state ?? {};
    const own = this.#dispatcher.since(id);
    const helpers = this.requests.helpersOf(id);
    const [since] = [id, ...helpers].flatMap((each) => this.#dispatcher.since(each) ?? []).sort();
    const isInProgress = this.#isInProgress(id);
    return {
      ...{ expert, askedBy, apart, trigger, automatic, conclusion, state: this.#stateOf(id, record), approvals },
      ...{ unread, unopened, tidied, stopped, since, replies, helps: this.requests.threadOf(id) },
      parts: helpers.length === 0 ? undefined : helpers.map((id) => ({
        id,
        expert: this.requests.get(id)!.expert,
        approvals: this.#chats.get(id)?.state.approvals ?? [],
      })),
      waitsForParts: (isInProgress && !this.#isOpen(id)) || undefined,
      ...(own && { activity: activity ?? undefined }),
      gist: own ? gistOf(messages ?? []) : record.gist,
      steps: record.steps,
      verified: this.conditions.count(id),
      stoppedSteps: isInProgress ? undefined : this.judged.of(id).open,
      problem: isInProgress ? undefined : problem,
      pullRequests: this.pullRequests.of(id),
      onComments: this.#onComments(id),
      asksBefore: this.#asksBefore(id),
      review: this.reviews.standing(id),
    };
  }

  #stateOf(id: string, { done, tidied }: RequestRecord): ExpertRequest["state"] {
    if (this.inquiries.of(id)) return "waiting";
    const states = this.requests.withHelpers(id).map((each) => this.#stateOfWork(each));
    const state = (["waiting", "working", "queued"] as const).find((each) => states.includes(each));
    if (state) return state;
    const needsWork = this.requests.withHelpers(id).some((each) => this.pullRequests.needWork(each));
    return (done || tidied) && !needsWork ? "done" : "waiting";
  }

  /** "waiting" if whoever works on a request needs a permission. undefined if nobody does */
  #stateOfWork(id: string): "waiting" | "working" | "queued" | undefined {
    if (!this.#dispatcher.isActive(id)) return this.#isOpen(id) ? "queued" : undefined;
    return this.#chats.get(id)?.state.approvals.length ? "waiting" : "working";
  }

  /** Each open conversation runs its own MCP servers, so the unused ones are closed. */
  async #closeUnused(): Promise<void> {
    for (const [id, chat] of this.#chats) {
      if (Date.now() - chat.lastUsedAt >= UNUSED_LIMIT_MS) await this.#close(id, chat);
    }
  }

  /** If someone opens it again in the meantime, they wait until it is closed. */
  #close(id: string, chat: Chat): Promise<void> {
    this.#chats.delete(id);
    const closing = chat
      .close()
      .catch((error) => console.error("Could not close a conversation", error))
      .finally(() => this.#closing.delete(id));
    this.#closing.set(id, closing);
    return closing;
  }

  /** What a request may read besides the folder that it works in */
  #foldersOf(chatId: string, expert?: ExpertProfile, project?: ProjectProfile): string[] {
    // The review agent works on the pull request only.
    if (this.reviews.has(chatId)) return [];
    const own = expert?.folders.flatMap(({ path }) => path ?? []) ?? [];
    return [...own, ...(project ? [project.directory, ...project.folders] : [this.projects.outside])];
  }

  /** Whether the user has changed what a conversation may use since it was opened, or taken back what was opened in it */
  #isOutdated(id: string, chat: Chat, withOpened: boolean): boolean {
    try {
      const request = this.requests.get(id);
      const { expert, project } = this.#basisOf(id, request);
      const folders = request && { folders: this.#foldersOf(id, expert, project) };
      const opened = request ? this.#openedFor(id, this.#copiesOf(id, request)) : [];
      if (withOpened && chat.opened.some((one) => !opened.some((other) => isSameTarget(one, other)))) return true;
      return !isDeepStrictEqual(chat.basis, { ...folders, project });
    } catch {
      // With a mistake in a file, it goes on as before.
      return false;
    }
  }
}

/** What the user has written, or whoever has asked for the work, without what the user has only allowed */
function wordsIn(messages: Message[]): string[] {
  return messages.flatMap((message) => (message.role === "user" && !message.quote?.allowed ? writtenIn(message) : []));
}

/** What the user has written in a message, also about lines */
const writtenIn = ({ text, parts }: Reply): string[] => [...(text ? [text] : []), ...notesIn(parts)];

/** For conversations whose commands get nothing more, or that have none */
const nothingOpened = () => ({ programs: [], opened: [], copies: () => [] });

/** What code a request may change. Copies need different names, and the project is more specific. */
function repositoriesOf(expert?: ExpertProfile, project?: ProjectProfile): Repository[] {
  const chosen = project?.repositories ?? [];
  const names = new Set(chosen.map(({ name }) => name.toLowerCase()));
  const own = expert?.repositories ?? [];
  return [...chosen, ...own.filter(({ name }) => !names.has(name.toLowerCase()))];
}
