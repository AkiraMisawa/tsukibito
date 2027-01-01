import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  applyChatEvent,
  type BrowserView,
  type ChangedCopy,
  type ChatEvent,
  type ChatState,
  type Decision,
  type Message,
  type OpenedAccess,
  type Question,
} from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import { targetOf, type Target } from "../shared/permissions.ts";
import type { ShownFile } from "./attachments.ts";
import type { Session } from "./engine.ts";
import { isFinal, sends, sendsOut } from "./finalCommands.ts";
import type { Judge } from "./judge.ts";
import type { Conditions } from "./conditions.ts";
import type { JudgedSteps } from "./judgedSteps.ts";
import type { LineNotes } from "./lineNotes.ts";
import type { Offers } from "./offers.ts";
import type { OpenCopy } from "./openCopies.ts";
import { applyRules, isInside, type Access, type Action, type Verdict } from "./permissions.ts";
import type { PermissionStore } from "./permissionStore.ts";
import { toQuestion, whyClosed, withRepository, type AccessQuestion, type Wanted } from "./reach.ts";
import { scopeOf } from "./scopes.ts";
import type { SecretGuard } from "./secretGuard.ts";
import { placesAbove } from "./sites.ts";

/** What the model hears of a question that ends without an answer */
const CLOSED = "The app was closed before the user answered.";
/** How long an agent has to stop when its conversation closes. One that hangs never does. */
const STOP_LIMIT_MS = 5000;
const STOPPED = "The work was stopped.";
/** What the model hears of an action that the user has declined */
export const DECLINED = "The user declined.";
/** Stands before the scope of what the user has refused in a conversation. It is saved. */
const REFUSED = "refused:";
/** When the judge says no this often, in a row or in all, the user is asked instead */
const ASK_AT = { inARow: 3, inAll: 20 };
/** How many commands the judge hears of when one of them wants to connect to a site */
const LATEST = 3;

/** What comes of a question that the user hasn't answered before. `doubt` is the same as in `Approval` */
type Outcome =
  | { kind: "pass" }
  /** `again` is whether the agent has tried it before */
  | { kind: "stop"; reason: string; again?: boolean }
  | { kind: "ask"; doubt?: string | null };

/** Who has allowed something: the user before, the judge, or the user now */
type AllowedBy = "before" | "judge" | "user";

/** What an expert hears when it has asked for something, and what it got */
export type AccessAnswer = { text: string; granted?: { access: OpenedAccess; by: AllowedBy }; declined?: true };

/** What the user has answered, and what they have said with a refusal */
type Answer = { decision: Decision; said?: string };

/** What the user has said with a refusal, as the model hears it */
const quote = (said: string) => `With the refusal, they said: "${said}"`;

type Listener = (event: ChatEvent) => void;

export type Options = {
  access: Access;
  /** The folders of programs that commands can read */
  programs: string[];
  /** The folders and sites that the user has opened for commands */
  opened: Target[];
  /** The copies of repositories that there are at the moment */
  copies: () => OpenCopy[];
  /** The folder of the app, which stays closed */
  home: string;
  permissions: PermissionStore;
  secrets: SecretGuard;
  judged: JudgedSteps;
  conditions: Conditions;
  lineNotes: LineNotes;
  judge: Judge;
  offers: Offers;
  /** Called when the judge has let a page of this site pass for the user, not in work that began by itself */
  onOpened: (site: string) => void;
  /** What it was opened with, to compare it with what would be used now */
  basis: unknown;
  /** What was said until whoever works on it took over */
  before: Message[];
  /** Puts back what the app has left out of a message to the model */
  complete: (message: Message) => Message;
  /** Called with every change, before the views are told */
  onEvent: (event: ChatEvent, chat: Chat) => void;
};

type SendOptions = {
  /** One that the model offers. The default of the model if not given */
  effort?: Effort | null;
  files?: ShownFile[];
  /** Set when the message is not from the user, because the work started by itself */
  automatic?: boolean;
};

/** One conversation. Wraps the session of an engine and tells every open view what changes. */
export class Chat {
  readonly #session: Session;
  readonly #listeners = new Set<Listener>();
  readonly #options: Options;
  /** Sites for commands that the user has allowed once, which is until the conversation closes */
  readonly #allowedOnce = new Set<string>();
  /** Tools that only read and that the judge has let pass, until the conversation closes */
  readonly #judged = new Set<string>();
  /** The latest commands since the last message. The judge has to know which ones want to connect to a site */
  #commands: string[] = [];
  /** Commands that leave the sandbox once, because the user or the judge has allowed them beforehand */
  readonly #leaving = new Set<string>();
  /** What came of it. A command can connect many times, also at once */
  readonly #connections = new Map<string, Promise<Outcome>>();
  /** How often the judge has said no since the user has last allowed something in spite of that */
  #refusals = { inARow: 0, inAll: 0 };
  readonly #waiting = new Map<string, PromiseWithResolvers<Answer>>();
  readonly #closed = Promise.withResolvers<void>();
  #state: ChatState;
  #automatic = false;
  /** What the user has said with a refusal, until the model hears it with what comes next */
  #said: string[] = [];
  #closing = false;
  /** Set from the moment that a reply is stopped until the next message */
  #stopping: Promise<void> | undefined;
  /** Breaks off what the judge is deciding when the reply is stopped */
  #judging = new AbortController();
  #lastUsedAt = Date.now();

  constructor(session: Session, options: Options) {
    this.#session = session;
    const { before, complete } = options;
    this.#state = {
      ...session.state,
      before,
      messages: session.state.messages.map(complete),
      kept: options.secrets.list(session.id).length,
      judged: { ...options.judged.of(session.id), offer: options.offers.of(session.id) },
      conditions: options.conditions.of(session.id),
      lineNotes: options.lineNotes.of(session.id),
    };
    this.#options = options;
    session.on((event) =>
      this.#publish(event.type === "message" ? { ...event, message: complete(event.message) } : event),
    );
  }

  get id(): string {
    return this.#session.id;
  }

  get state(): ChatState {
    return this.#state;
  }

  /** Whether the last message was not from the user, because the work started by itself */
  get automatic(): boolean {
    return this.#automatic;
  }

  /** Resolves when the conversation is closed and no more changes will come. */
  get closed(): Promise<void> {
    return this.#closed.promise;
  }

  /** See `Options` */
  get basis(): unknown {
    return this.#options.basis;
  }

  /** See `Options` */
  get opened(): readonly Target[] {
    return this.#options.opened;
  }

  /** The folders that were opened for commands so far, those of programs as well */
  get openedFolders(): string[] {
    const { programs, opened } = this.#options;
    return [...programs, ...opened.flatMap(({ kind, target }) => (kind === "folder" ? target : []))];
  }

  /** Whether the agent can open the files of the user. Not among code of others, whose tests it runs */
  get opensFiles(): boolean {
    const { directory, foreign } = this.#options.access;
    return directory !== null && !foreign;
  }

  /** Whether a view is open */
  get watched(): boolean {
    return this.#listeners.size > 0;
  }

  /** Now, if a view is open or a reply is in progress. */
  get lastUsedAt(): number {
    return this.watched || this.#state.running ? Date.now() : this.#lastUsedAt;
  }

  /** Passes the current state once and every change after it. Call the result to stop. */
  subscribe(listener: Listener): () => void {
    listener({ type: "snapshot", state: this.#state });
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
      this.#lastUsedAt = Date.now();
    };
  }

  async send(text: string, model: string, options: SendOptions = {}): Promise<void> {
    const { effort = null, files = [], automatic = false } = options;
    this.#automatic = automatic;
    this.#stopping = undefined;
    this.#judging = new AbortController();
    this.#commands = [];
    this.#leaving.clear();
    this.#connections.clear();
    this.#publish({ type: "started" });
    try {
      if (model !== this.#state.model || effort !== this.#state.effort) {
        await this.#session.switchTo(model, effort);
      }
      await this.#session.send(text, files);
    } catch (error) {
      this.#publish({ type: "failed", error: (error as Error).message });
      this.#publish({ type: "finished" });
      throw error;
    }
  }

  /** Shows the messages that wait for their turn, and when and why a reply that was broken off goes on. */
  showQueue(messages: Message[], pause: { resumesAt?: string; outage?: string }): void {
    const { resumesAt = null, outage = null } = pause;
    const { queue, resumesAt: shown } = this.#state;
    if (resumesAt === shown && isDeepStrictEqual(messages, queue)) return;
    this.#publish({ type: "queue", messages, resumesAt, outage });
  }

  /** Called when a secret was kept from the model, or from others. */
  showKept(): void {
    this.#publish({ type: "kept", count: this.#options.secrets.list(this.id).length });
  }

  /** Called when the judge has decided about a step, or the user about what it has stopped or what is suggested. */
  showJudged(): void {
    const { judged, offers } = this.#options;
    this.#publish({ type: "judged", judged: { ...judged.of(this.id), offer: offers.of(this.id) } });
  }

  /** Called when an expert or the user has changed what has to hold, or the work with it is over. */
  showConditions(): void {
    this.#publish({ type: "conditions", conditions: this.#options.conditions.of(this.id) });
  }

  /** Called when the user has sent or put away notes on lines, or one has got its answer. */
  showLineNotes(): void {
    this.#publish({ type: "lineNotes", lineNotes: this.#options.lineNotes.of(this.id) });
  }

  /** Called with every change of the browser beside the conversation. */
  showBrowser(browser: BrowserView | null): void {
    this.#publish({ type: "browser", browser });
  }

  /** Called when the copies have been compared with what was published last. */
  showChanges(changes: ChangedCopy[]): void {
    if (!isDeepStrictEqual(changes, this.#state.changes)) this.#publish({ type: "changes", changes });
  }

  /**
   * Called before the agent uses a tool. Waits for the user's answer if one is needed, or until the
   * agent waits no longer.
   */
  async review(action: Action, givenUp?: AbortSignal): Promise<Verdict> {
    // What is stopped at the same time isn't what the agent does this instead of.
    const stopped = this.#state.judged.open.map(({ id }) => id);
    const verdict = await this.#check(action, givenUp);
    if (verdict.allowed && isStep(action) && this.#options.judged.skip(this.id, stopped)) this.showJudged();
    if (action.kind === "command" && verdict.allowed) this.#note(action.command);
    if (!this.#stopping) return verdict;
    // Until the agent has stopped, it would go on with whatever it hears, also with a refusal.
    await this.#stopping.catch(() => {});
    return verdict.allowed ? { allowed: false, reason: STOPPED } : verdict;
  }

  async #check(action: Action, givenUp?: AbortSignal): Promise<Verdict> {
    const ruling = applyRules(action, this.#options.access);
    if (ruling.kind === "deny") return { allowed: false, reason: ruling.reason };
    try {
      await this.#options.secrets.checkAction(this.id, action, this.#options.access.directory);
      const question = ruling.kind === "ask" ? this.#complete(ruling.question) : await this.#beforeSending(action);
      if (question === null) return { allowed: true };
      const { by, said } = await this.#settle(question, givenUp);
      if (by !== null) return { allowed: true };
      if (!said) return { allowed: false, reason: DECLINED };
      // The model hears nothing of a command until it has ended.
      if (action.kind === "network") this.#said.push(said);
      return { allowed: false, reason: `${DECLINED} ${quote(said)}` };
    } catch (error) {
      return { allowed: false, reason: (error as Error).message };
    }
  }

  #note(command: string): void {
    this.#commands = [...this.#commands, command].slice(-LATEST);
  }

  #complete(question: Question): Question {
    const copies = this.#options.copies();
    if (question.kind === "command") return withRepository(question, copies);
    if (question.kind === "network") return withRepository({ ...question, commands: this.#commands }, copies);
    return question;
  }

  /**
   * An engine that opens sites for all commands doesn't ask when one of them sends something there.
   * Returns the question that is due then.
   */
  async #beforeSending(action: Action): Promise<Question | null> {
    if (action.kind !== "command" || !action.sandboxed || !sends(action.command)) return null;
    const sites = this.#options.opened.flatMap(({ kind, target }) => (kind === "connection" ? target : []));
    const site = sites.find((name) => action.command.includes(name)) ?? sites[0];
    if (site === undefined || (await this.#session.siteAccess()) !== "opened") return null;
    return withRepository({ kind: "network", site, commands: [action.command] }, this.#options.copies());
  }

  /**
   * Whether a command leaves the sandbox without a question, because exactly this was allowed: for
   * once, or for good in its repository.
   */
  leaves(command: string): boolean {
    if (this.#closing || this.#stopping) return false;
    const question = this.#complete({ kind: "command", command });
    if (!this.#leaving.delete(command) && !this.#useGrant(question) && !this.#options.judged.take(this.id, question)) return false;
    this.#note(command);
    return true;
  }

  /**
   * An expert asks for something that the sandbox keeps from commands. Opens it if the user or the
   * judge agrees, and returns what the model hears. Throws why it can't be opened. Nobody is asked if
   * it is clear who has allowed it.
   */
  async askForAccess(wanted: Wanted, givenBy?: AllowedBy): Promise<AccessAnswer> {
    const question = await this.questionFor(wanted);
    if (question === null) return { text: "Your commands can read that already." };
    const { by, said } = givenBy ? { by: givenBy, said: null } : await this.#settle(question);
    if (said) this.#said.push(said);
    if (by === null) return { text: "The user declined. Go on without it, or end with what you need and why.", declined: true };
    if (question.kind === "command") {
      const { command } = question;
      this.#leaving.add(command);
      return {
        text: `Allowed. It leaves the sandbox once if you run exactly this:\n${command}`,
        granted: { access: { kind: "command", target: question.inCopy ?? command }, by },
      };
    }
    if (question.kind === "network") {
      await this.#open({ kind: "connection", target: question.site });
      return { text: "Allowed. Commands in the sandbox reach it now.", granted: { access: { kind: "site", target: question.site }, by } };
    }
    await this.#open({ kind: "folder", target: question.path });
    return { text: "Allowed. You and your commands can read it now.", granted: { access: { kind: "folder", target: question.path }, by } };
  }

  /** null if commands can read that already. Throws why nobody is asked about it. */
  async questionFor(wanted: Wanted): Promise<AccessQuestion | null> {
    const { access, programs, home } = this.#options;
    const question = toQuestion(wanted, this.#options.copies(), this.#commands, [...access.closed, home]);
    if (question.kind === "folder") {
      const open = [access.directory ?? [], access.folders, access.workspace ?? [], programs].flat();
      if (open.some((folder) => isInside(question.path, folder))) return null;
    }
    if (question.kind === "network" && (await this.#session.siteAccess()) === null) {
      throw new Error("On this computer, the sandbox can't open single sites. Ask for the command that needs it.");
    }
    return question;
  }

  /** Opens what the user has allowed for good in a repository. Called when there is a copy of it. */
  async openFor(place: string): Promise<void> {
    const { permissions } = this.#options;
    for (const target of permissions.openedFor(this.id, [place])) {
      await this.#open(target);
      permissions.use({ ...target, repository: place });
    }
  }

  async #open(target: Target): Promise<void> {
    const { access, opened, home } = this.#options;
    if (opened.some((one) => one.kind === target.kind && one.target === target.target)) return;
    if (target.kind === "connection") await this.#session.openSite(target.target);
    else {
      // It was saved some time ago, and could lead elsewhere by now.
      if (whyClosed(target.target, [...access.closed, home])) return;
      await this.#session.openFolders([target.target]);
      access.folders.push(target.target);
    }
    opened.push(target);
  }

  /**
   * Returns whether the user agrees. Asks them, unless they have allowed it before or the judge finds
   * that they want it. Throws if that ends before there is an answer, or if the judge says no.
   */
  async confirm(question: Question, givenUp?: AbortSignal): Promise<boolean> {
    const { by, said } = await this.#settle(question, givenUp);
    if (said) this.#said.push(said);
    return by !== null;
  }

  /** What the user has said with a refusal since the last time, for the model. null if nothing */
  takeSaid(): string | null {
    return this.#said.length > 0 ? this.#said.splice(0).map(quote).join("\n") : null;
  }

  /** The same for a step in the browser, which the agent may take in place of one that was stopped */
  async confirmStep(question: Question): Promise<boolean> {
    const stopped = this.#state.judged.open.map(({ id }) => id);
    const allowed = await this.confirm(question);
    if (allowed && this.#options.judged.skip(this.id, stopped)) this.showJudged();
    return allowed;
  }

  /** The same as `confirm`, and returns who has agreed, or null for nobody, and what the user has said with a refusal. */
  async #settle(question: Question, givenUp?: AbortSignal): Promise<{ by: AllowedBy | null; said?: string }> {
    const { permissions, secrets } = this.#options;
    await secrets.checkQuestion(this.id, question);
    if (this.#mayGoOn(question, givenUp)) return { by: "before" };
    const outcome = await this.#decide(question, givenUp);
    if (outcome.kind === "pass" || this.#mayGoOn(question, givenUp)) return { by: outcome.kind === "pass" ? "judge" : "before" };
    if (outcome.kind === "stop") throw new Error(describeStop(outcome));

    const id = randomUUID();
    const answer = Promise.withResolvers<Answer>();
    this.#waiting.set(id, answer);
    const eachTime = permissions.mustAsk(question) || undefined;
    const isOnce = !this.#canBeGranted(question) || undefined;
    const { doubt } = outcome;
    // What the judge doubts is no reason to allow more than that.
    const below = question.kind === "page" && doubt === undefined ? placesAbove(question.site)[0] : undefined;
    this.#publish({ type: "asked", approval: { id, ...question, doubt, eachTime, isFinal: isOnce, below } });
    givenUp?.addEventListener("abort", () => this.#withdraw(id, givenUp.reason), { once: true });
    const { decision, said } = await answer.promise;
    const scope = scopeOf(question);
    const target = decision === "below" && below ? { kind: "site" as const, target: below } : targetOf(question);
    if (scope && decision === "session") permissions.add(this.id, scope);
    if (decision === "deny" && !this.#stopping) permissions.add(this.id, REFUSED + (scope ?? question.kind));
    if (doubt && decision !== "deny") this.#refusals = { inARow: 0, inAll: 0 };
    // A command can connect to a site many times.
    if (scope && decision === "once" && question.kind === "network") this.#allowedOnce.add(scope);
    if (target && !isOnce && (decision === "always" || decision === "below")) {
      permissions.allow(target);
      permissions.use(target);
    }
    for (const { id, ...other } of this.#state.approvals) {
      if (this.#isAllowed(other)) this.answer(id, "once");
    }
    return decision === "deny" ? { by: null, said } : { by: "user" };
  }

  /** Whether the user has allowed it before. Throws if the reply doesn't go on. */
  #mayGoOn(question: Question, givenUp?: AbortSignal): boolean {
    if (this.#closing) throw new Error(CLOSED);
    if (this.#stopping) throw new Error(STOPPED);
    givenUp?.throwIfAborted();
    return this.#isAllowed(question);
  }

  /** The same connection gets the same answer until the next message. */
  #decide(question: Question, givenUp?: AbortSignal): Promise<Outcome> {
    if (question.kind !== "network") return this.#judge(question, givenUp);
    const key = JSON.stringify([question.site, question.commands]);
    const outcome = this.#connections.get(key) ?? this.#judge(question);
    this.#connections.set(key, outcome);
    return outcome;
  }

  /** Has the judge decide if the user wants that, and notes what it lets pass and what it stops. */
  async #judge(question: Question, givenUp?: AbortSignal): Promise<Outcome> {
    const { access, judge, judged, permissions } = this.#options;
    const scope = scopeOf(question);
    const isCommand = question.kind === "command" || question.kind === "network";
    // The model could try again, and find a judge that has another opinion than the user.
    const isRefused = permissions.has(this.id, REFUSED + (scope ?? question.kind));
    if (!judge.active || isRefused || permissions.mustAsk(question)) return { kind: "ask" };
    if (isCommand && access.foreign) return { kind: "ask" };
    if (scope && this.#judged.has(scope)) return { kind: "pass" };
    const before = judged.again(this.id, question);
    if (before !== null) {
      this.showJudged();
      // This ends an agent that does nothing but try again.
      const inAll = ++this.#refusals.inAll;
      return inAll >= ASK_AT.inAll ? { kind: "ask", doubt: before } : { kind: "stop", reason: before, again: true };
    }
    const asking = { id: this.id, model: this.#state.model! };
    const signals = [this.#judging.signal, ...(givenUp ? [givenUp] : [])];
    const judgement = await judge.decide(question, asking, AbortSignal.any(signals));
    if (!judgement || judgement.decision === "ask") return { kind: "ask", doubt: judgement?.reason };
    // The user may have stopped the reply or allowed it for good in the meantime.
    if (this.#mayGoOn(question, givenUp)) return { kind: "pass" };
    const { decision, reason, step } = judgement;
    if (decision === "stop") {
      const inARow = this.#refusals.inARow + 1;
      const inAll = this.#refusals.inAll + 1;
      this.#refusals = { inARow, inAll };
      const isUpToUser = inARow >= ASK_AT.inARow || inAll >= ASK_AT.inAll || judged.awaits(this.id, step);
      if (isUpToUser) return { kind: "ask", doubt: reason };
    } else {
      this.#refusals.inARow = 0;
      // An address can carry something out each time. The servers of the tools are the user's own.
      if (scope && question.kind === "tool" && question.readOnly) this.#judged.add(scope);
    }
    judged.add({ chatId: this.id, step, reason, stopped: decision === "stop" ? "open" : undefined });
    if (question.kind === "page" && decision === "allow" && !this.#automatic) this.#options.onOpened(question.site);
    this.showJudged();
    return decision === "stop" ? { kind: "stop", reason } : { kind: "pass" };
  }

  /** Whether the user has agreed to such questions, or to exactly this step. Counts as a use. */
  #isAllowed(question: Question): boolean {
    const { judged, permissions } = this.#options;
    if (permissions.mustAsk(question)) return false;
    const scope = scopeOf(question);
    if (scope && (permissions.has(this.id, scope) || this.#allowedOnce.has(scope))) return true;
    if (this.#useGrant(question)) return true;
    if (!judged.take(this.id, question)) return false;
    if (scope && question.kind === "network") this.#allowedOnce.add(scope);
    this.#refusals = { inARow: 0, inAll: 0 };
    return true;
  }

  /** Whether the user has allowed it for good. Counts as a use. */
  #useGrant(question: Question): boolean {
    const target = targetOf(question);
    return target !== null && this.#canBeGranted(question) && this.#options.permissions.use(target);
  }

  /** What can't be undone is asked each time, and so is everything while the code comes from others. */
  #canBeGranted(question: Question): boolean {
    if (question.kind === "command") return !this.#options.access.foreign && !isFinal(question.command);
    if (question.kind === "network") return !this.#options.access.foreign && !sendsOut(question.commands.join("\n"));
    return true;
  }

  /** Lets the agent and its commands open files that were attached, if it can open any. */
  async openAttached(folders: string[]): Promise<void> {
    const { access } = this.#options;
    const added = folders.filter((folder) => !access.folders.includes(folder));
    if (!this.opensFiles || added.length === 0) return;
    await this.#session.openFolders(added);
    access.folders.push(...added);
  }

  /** Lets commands read the folders of programs. Returns those that they couldn't read before. */
  async openPrograms(folders: string[]): Promise<string[]> {
    const { programs } = this.#options;
    const added = folders.filter((folder) => !programs.some((open) => isInside(folder, open)));
    if (added.length > 0) await this.#session.openFolders(added);
    programs.push(...added);
    return added;
  }

  /** Passes on the user's answer, and what they say with a refusal. Returns false if nothing is waiting for it. */
  answer(id: string, decision: Decision, said?: string): boolean {
    const answer = this.#waiting.get(id);
    if (!answer) return false;
    this.#waiting.delete(id);
    this.#publish({ type: "answered", id });
    answer.resolve({ decision, said });
    return true;
  }

  /** Takes back a question whose answer would have no effect any more. */
  #withdraw(id: string, reason: Error): void {
    const answer = this.#waiting.get(id);
    if (!answer) return;
    this.#waiting.delete(id);
    this.#publish({ type: "answered", id });
    answer.reject(reason);
  }

  async stop(): Promise<void> {
    this.#stopping = this.#session.stop();
    this.#judging.abort();
    for (const id of this.#waiting.keys()) this.answer(id, "deny");
    await this.#stopping;
  }

  async close(): Promise<void> {
    this.#closing = true;
    // The model stops first, or it would go on without the answers and ask for something else.
    this.#stopping = this.#session.stop();
    this.#judging.abort();
    // Not the same as a refusal: if the work goes on after a restart, the question comes again.
    for (const answer of this.#waiting.values()) answer.reject(new Error(CLOSED));
    this.#waiting.clear();
    await Promise.race([this.#stopping, sleep(STOP_LIMIT_MS, undefined, { ref: false })]);
    await this.#session.close();
    // The session can't report the end any more, so tell those who wait for the reply.
    if (this.#state.running) this.#publish({ type: "finished" });
    this.#closed.resolve();
  }

  #publish(event: ChatEvent): void {
    this.#state = applyChatEvent(this.#state, event);
    this.#lastUsedAt = Date.now();
    this.#options.onEvent(event, this);
    for (const listener of this.#listeners) listener(event);
  }
}

/** Whether the agent gets on with its work by this. Looking into files that it may read doesn't count. */
function isStep({ kind }: Action): boolean {
  return kind === "page" || kind === "tool" || kind === "command";
}

/** What the model hears when the judge says no */
function describeStop({ reason, again }: { reason: string; again?: boolean }): string {
  if (again) return "The user sees this below your reply now and can allow it there. End your reply, and say what you need it for.";
  return `The app stopped this, not the user: ${reason}\nFind another way that respects this, or go on without it. Don't get the same done by a detour. If you can't do without it, do the rest first and then try exactly this again. The user can then allow it below your reply.`;
}

/** The sites whose pages the user has refused in one of the conversations with these scopes */
export function refusedSites(scopes: string[]): string[] {
  const start = `${REFUSED}page:`;
  return scopes.flatMap((scope) => (scope.startsWith(start) ? scope.slice(start.length) : []));
}
