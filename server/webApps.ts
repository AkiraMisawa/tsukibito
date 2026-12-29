import type { WebAppStep, WebAppView, WebAppWish } from "../shared/chat.ts";
import { UserError } from "./errors.ts";
import type { View } from "./ownSandbox.ts";
import { type OpenView, WebPage } from "./webPage.ts";
import { WebServer } from "./webServer.ts";

/** How long a server goes on after its last use */
const UNUSED_LIMIT_MS = 15 * 60_000;

type Start = {
  /** The repository that the web app is from */
  name: string;
  command: string;
  /** What to open, such as "/orders" */
  path: string;
  /** The copy that the command runs in */
  directory: string;
  visible: View;
  /** Asks the user where this computer has no sandbox */
  confirm: () => Promise<boolean>;
  signal: AbortSignal;
};

/** What an expert does on the page, and how much it then wants to see of it */
type Use = { steps: string[]; part?: number; picture?: boolean; signal?: AbortSignal };

/** A page as it is now, for the model */
export type Look = { text: string; picture?: Buffer };

type Options = {
  openView: OpenView;
  /** Called with every change of what the user can see */
  onChange: (chatId: string, webApp: WebAppView) => void;
  /** Whether a reply is in progress, so that the expert could want to use the page */
  isAtWork: (chatId: string) => boolean;
};

/** The web apps that experts try, at most one in each conversation */
export class WebApps {
  readonly #options: Options;
  readonly #trials = new Map<string, Trial>();

  constructor(options: Options) {
    this.#options = options;
  }

  /** Starts the server and opens the app, in place of the one before. Returns null if the user declines. */
  start(chatId: string, start: Start): Promise<Look | null> {
    const { openView, onChange, isAtWork } = this.#options;
    const found = this.#trials.get(chatId);
    const trial = found ?? new Trial(openView, (view) => onChange(chatId, view), () => isAtWork(chatId));
    this.#trials.set(chatId, trial);
    return trial.inTurn(() => trial.start(start));
  }

  /** Takes the steps one after another, until one fails. */
  async use(chatId: string, wanted: Use): Promise<Look> {
    const trial = this.#trials.get(chatId);
    if (!trial) throw new Error(NOTHING_OPEN);
    return trial.inTurn(() => trial.use(wanted));
  }

  /** Does what the user wants, also while the expert is at work. */
  async wish(chatId: string, wish: WebAppWish): Promise<void> {
    await this.#find(chatId).wish(wish);
  }

  /** What the server has said lately */
  logOf(chatId: string): string {
    return this.#find(chatId).log;
  }

  /** Called when a reply ends. Nobody waits for the page then. */
  rest(chatId: string): void {
    this.#trials.get(chatId)?.rest();
  }

  /** Called when a conversation closes. */
  async close(chatId: string): Promise<void> {
    const trial = this.#trials.get(chatId);
    this.#trials.delete(chatId);
    await trial?.close();
  }

  async stop(): Promise<void> {
    await Promise.all([...this.#trials.keys()].map((id) => this.close(id)));
  }

  #find(chatId: string): Trial {
    const trial = this.#trials.get(chatId);
    if (!trial) throw new UserError("web-app-over", undefined, 409);
    return trial;
  }
}

const NOTHING_OPEN = "No web app is open. Call start_web_app first";

/** The web app of one conversation */
class Trial {
  readonly #openView: OpenView;
  readonly #onChange: (view: WebAppView) => void;
  readonly #isAtWork: () => boolean;
  readonly #closing = new AbortController();
  #open: { server: WebServer; page: WebPage } | undefined;
  /** What was started last, for the user to start it again */
  #start: Start | undefined;
  /** What the server had said when it ended */
  #lastLog = "";
  /** What was called last. A model can call several tools at once */
  #last: Promise<unknown> = Promise.resolve();
  #unused: NodeJS.Timeout | undefined;
  /** Why there is no page any more, until the expert has heard it */
  #ended: string | undefined;
  #step: WebAppStep | null = null;
  /** Set while the user has the page and the expert has to wait. Ends when they give it back */
  #taken: PromiseWithResolvers<void> | undefined;
  /** Whether the user has done something on the page that the expert hasn't seen yet */
  #touched = false;

  constructor(openView: OpenView, onChange: (view: WebAppView) => void, isAtWork: () => boolean) {
    this.#openView = openView;
    this.#onChange = onChange;
    this.#isAtWork = isAtWork;
  }

  get log(): string {
    return this.#open?.server.log ?? this.#lastLog;
  }

  inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#last.then(() => {
      this.#closing.signal.throwIfAborted();
      return work();
    });
    this.#last = turn.catch(() => {});
    return turn.finally(() => this.#show({ step: null }));
  }

  async start(start: Start): Promise<Look | null> {
    await this.#end();
    const sandboxed = await WebServer.hasSandbox();
    if (!sandboxed && !(await start.confirm())) return null;
    this.#start = start;
    await this.#run(start, sandboxed);
    return this.#look({});
  }

  async use({ steps, signal = this.#closing.signal, ...wanted }: Use): Promise<Look> {
    for (const [index, step] of steps.entries()) {
      if (await this.#wasTaken(signal)) {
        const skipped = index === 0 ? "None of the steps was taken" : `The steps from "${step}" on were not taken`;
        return this.#lookAfter(`The user has used the page. ${skipped}`, wanted);
      }
      try {
        await this.#open?.page.do(step, (step) => this.#show({ step }));
      } catch (error) {
        const skipped = index + 1 < steps.length ? ". The steps after it were not taken" : "";
        return this.#lookAfter(`Failed at "${step}": ${(error as Error).message}${skipped}`, wanted);
      }
    }
    if (await this.#wasTaken(signal)) return this.#lookAfter("The user has used the page", wanted);
    return this.#look(wanted);
  }

  async wish(wish: WebAppWish): Promise<void> {
    if (wish.do === "give") return this.#give();
    if (wish.do === "start") return this.#startAgain();
    if (wish.do === "stop") {
      this.#give();
      return this.#end("The user has stopped the web app");
    }
    if (!this.#open) throw new UserError("web-app-over", undefined, 409);
    const { page } = this.#open;
    if (wish.do === "width") return page.resize(wish.width);
    if (wish.do === "open" && !page.has(wish.path)) throw new UserError("web-app-elsewhere");
    this.#touch();
    // What is wrong with a page stands on the page.
    if (wish.do === "open") await page.open(wish.path).catch(() => {});
    if (wish.do === "reload") await page.reload();
    if (wish.do === "back") await page.travel(-1);
    if (wish.do === "forward") await page.travel(1);
  }

  rest(): void {
    this.#give();
  }

  async close(): Promise<void> {
    this.#closing.abort(new Error("The conversation was closed"));
    this.#give();
    this.#open?.page.close();
    await this.#last;
    await this.#end();
  }

  /** The user does without the sandbox by starting it themselves where there is none. */
  async #startAgain(): Promise<void> {
    await this.inTurn(async () => {
      if (this.#open || !this.#start) return;
      const signal = this.#closing.signal;
      await this.#run({ ...this.#start, signal }, await WebServer.hasSandbox());
      this.#touched = true;
      this.#keepOpen();
    }).catch((error: Error) => {
      this.#lastLog = error.message;
      throw new UserError("web-app-not-started");
    });
  }

  async #run({ command, path, directory, visible, signal }: Start, sandboxed: boolean): Promise<void> {
    this.#show({ step: { kind: "start", on: "" } });
    const signals = AbortSignal.any([signal, this.#closing.signal]);
    const server = await WebServer.start(command, { directory, view: visible, sandboxed, signal: signals });
    try {
      signals.throwIfAborted();
      const page = await WebPage.open(this.#openView, server.address, path, () => this.#show());
      page.onTouched(() => this.#touch());
      this.#open = { server, page };
      this.#touched = false;
      server.onEnd(() => this.#open?.server === server && void this.#checkServer(server));
      this.#show();
    } catch (error) {
      await server.stop();
      throw error;
    }
  }

  /** The user does something on the page, so it is theirs if the expert is at work. */
  #touch(): void {
    this.#touched = true;
    this.#keepOpen();
    if (this.#taken || !this.#isAtWork()) return;
    this.#taken = Promise.withResolvers();
    this.#show();
  }

  #give(): void {
    this.#taken?.resolve();
    this.#taken = undefined;
    this.#show();
  }

  /** Waits until the user gives the page back. Returns whether they have done something on it. */
  async #wasTaken(signal: AbortSignal): Promise<boolean> {
    if (this.#taken) {
      const stopped = Promise.withResolvers<never>();
      const onStop = () => stopped.reject(signal.reason);
      signal.addEventListener("abort", onStop, { once: true });
      if (signal.aborted) onStop();
      await Promise.race([this.#taken.promise, stopped.promise]).finally(() => signal.removeEventListener("abort", onStop));
    }
    const touched = this.#touched;
    this.#touched = false;
    return touched;
  }

  async #lookAfter(what: string, wanted: Omit<Use, "steps">): Promise<Look> {
    const { text, picture } = await this.#look(wanted);
    return { text: `${what}\n\n${text}`, picture };
  }

  async #look({ part, picture }: Omit<Use, "steps">): Promise<Look> {
    if (this.#open) await this.#checkServer(this.#open.server);
    if (!this.#open) {
      const reason = this.#ended ?? NOTHING_OPEN;
      this.#ended = undefined;
      throw new Error(reason);
    }
    const { server, page } = this.#open;
    this.#keepOpen();
    this.#show({ step: { kind: "look", on: "" } });
    const text = await page.read(part);
    const messages = page.takeMessages();
    const log = server.takeLog();
    return {
      text: [
        text,
        messages.length > 0 && `The page said:\n${messages.join("\n")}`,
        log && `The server said:\n${log}`,
      ].filter(Boolean).join("\n\n"),
      picture: picture ? await page.picture() : undefined,
    };
  }

  /** Stops the server if it has ended by itself, or if others reach it. */
  async #checkServer(server: WebServer): Promise<void> {
    const reason = await server.check().then(() => null, ({ message }: Error) => message);
    if (reason === null) return;
    await this.#end([`The server is stopped. ${reason}`, server.takeLog()].filter(Boolean).join("\n"));
  }

  /** Counts a use. While the user looks at the page, it is in use. */
  #keepOpen(): void {
    clearTimeout(this.#unused);
    const end = () => {
      if (this.#open?.page.isShown) this.#keepOpen();
      else void this.inTurn(() => this.#end());
    };
    this.#unused = setTimeout(end, UNUSED_LIMIT_MS).unref();
  }

  /** `reason` is what the expert hears if it still wants to use the page. */
  async #end(reason?: string): Promise<void> {
    clearTimeout(this.#unused);
    const open = this.#open;
    this.#open = undefined;
    this.#ended = reason;
    if (!open) return;
    this.#lastLog = open.server.log;
    open.page.close();
    this.#show();
    await open.server.stop();
  }

  /** Tells the views what there is to see now. */
  #show(change: { step?: WebAppStep | null } = {}): void {
    if (change.step !== undefined) this.#step = change.step;
    if (!this.#start || this.#closing.signal.aborted) return;
    this.#onChange({
      name: this.#start.name,
      page: this.#open?.page.id ?? null,
      address: this.#open?.server.address ?? "",
      ...(this.#open?.page.place ?? { path: "", canGoBack: false, canGoForward: false }),
      width: this.#open?.page.width ?? null,
      step: this.#step,
      taken: this.#taken !== undefined,
    });
  }
}
