import type { View } from "./ownSandbox.ts";
import { type OpenView, WebPage } from "./webPage.ts";
import { WebServer } from "./webServer.ts";

/** How long a server goes on after its last use */
const UNUSED_LIMIT_MS = 15 * 60_000;

type Start = {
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
type Use = { steps: string[]; part?: number; picture?: boolean };

/** A page as it is now, for the model */
export type Look = { text: string; picture?: Buffer };

/** The web apps that experts try, at most one in each conversation */
export class WebApps {
  readonly #openView: OpenView;
  readonly #trials = new Map<string, Trial>();

  constructor(openView: OpenView) {
    this.#openView = openView;
  }

  /** Starts the server and opens the app, in place of the one before. Returns null if the user declines. */
  start(chatId: string, options: Start): Promise<Look | null> {
    const trial = this.#trials.get(chatId) ?? new Trial(this.#openView);
    this.#trials.set(chatId, trial);
    return trial.inTurn(() => trial.start(options));
  }

  /** Takes the steps one after another, until one fails. */
  async use(chatId: string, wanted: Use): Promise<Look> {
    const trial = this.#trials.get(chatId);
    if (!trial) throw new Error(NOTHING_OPEN);
    return trial.inTurn(() => trial.use(wanted));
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
}

const NOTHING_OPEN = "No web app is open. Call start_web_app first";

/** The web app of one conversation */
class Trial {
  readonly #openView: OpenView;
  readonly #closing = new AbortController();
  #open: { server: WebServer; page: WebPage } | undefined;
  /** What was called last. A model can call several tools at once */
  #last: Promise<unknown> = Promise.resolve();
  #unused: NodeJS.Timeout | undefined;

  constructor(openView: OpenView) {
    this.#openView = openView;
  }

  inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#last.then(() => {
      this.#closing.signal.throwIfAborted();
      return work();
    });
    this.#last = turn.catch(() => {});
    return turn;
  }

  async start({ command, path, directory, visible, confirm, signal }: Start): Promise<Look | null> {
    await this.#end();
    const sandboxed = await WebServer.hasSandbox();
    if (!sandboxed && !(await confirm())) return null;
    const signals = AbortSignal.any([signal, this.#closing.signal]);
    const server = await WebServer.start(command, { directory, view: visible, sandboxed, signal: signals });
    try {
      signals.throwIfAborted();
      this.#open = { server, page: await WebPage.open(this.#openView, server.address, path) };
    } catch (error) {
      await server.stop();
      throw error;
    }
    return this.#look({});
  }

  async use({ steps, ...wanted }: Use): Promise<Look> {
    for (const [index, step] of steps.entries()) {
      try {
        await this.#open?.page.do(step);
      } catch (error) {
        const { text, picture } = await this.#look(wanted);
        const skipped = index + 1 < steps.length ? ". The steps after it were not taken" : "";
        return { text: `Failed at "${step}": ${(error as Error).message}${skipped}\n\n${text}`, picture };
      }
    }
    return this.#look(wanted);
  }

  async close(): Promise<void> {
    this.#closing.abort(new Error("The conversation was closed"));
    this.#open?.page.close();
    await this.#last;
    await this.#end();
  }

  async #look({ part, picture }: Omit<Use, "steps">): Promise<Look> {
    if (!this.#open) throw new Error(NOTHING_OPEN);
    const { server, page } = this.#open;
    clearTimeout(this.#unused);
    this.#unused = setTimeout(() => void this.inTurn(() => this.#end()), UNUSED_LIMIT_MS).unref();
    try {
      await server.check();
    } catch (error) {
      const log = server.takeLog();
      await this.#end();
      throw new Error([`The server is stopped. ${(error as Error).message}`, log].filter(Boolean).join("\n"));
    }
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

  async #end(): Promise<void> {
    clearTimeout(this.#unused);
    const open = this.#open;
    this.#open = undefined;
    open?.page.close();
    await open?.server.stop();
  }
}
