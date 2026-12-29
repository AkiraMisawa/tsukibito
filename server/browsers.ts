import { randomUUID } from "node:crypto";
import type { BrowserStep, BrowserTab, BrowserView, BrowserWish, Deed, Question } from "../shared/chat.ts";
import type { PagePart } from "../shared/inquiries.ts";
import { UserError } from "./errors.ts";
import { isOwn } from "./ownAddress.ts";
import type { View } from "./ownSandbox.ts";
import { isLocal } from "./permissions.ts";
import { type OpenView, splitStep, WebPage } from "./webPage.ts";
import { WebServer } from "./webServer.ts";

/** How long a page stays open after its last use if nobody looks at it, and how long a server goes on */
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

/** What an agent does in the browser, and how much it then wants to see of the page */
type Use = {
  steps: string[];
  part?: number;
  picture?: boolean;
  signal?: AbortSignal;
  /** Asks the user or the judge. Throws if the judge says no */
  confirm: (question: Question) => Promise<boolean>;
};
type Wanted = Pick<Use, "part" | "picture" | "confirm">;

/** A page as it is now, for the model. `site` is set if the user can find it beside the conversation since then */
export type Look = { text: string; picture?: Buffer; site?: string };

/** So many pictures of a web app are kept for the list of what an expert has tried. */
const MOST_PICTURES = 40;

type Options = {
  openView: OpenView;
  /** The address of the app itself, which no page may reach */
  own: () => string;
  /** Called with every change of what the user can see */
  onChange: (chatId: string, browser: BrowserView | null) => void;
  /** Whether a reply is in progress, so that the agent could want to use a page */
  isAtWork: (chatId: string) => boolean;
};

/** What all browsers know. They share the sign-ins, too, see desktop/view.ts */
type Shared = Pick<Options, "openView" | "own"> & {
  /** Whether the user has signed in anywhere. A site can then know them without a sign-in of its own. */
  hasSignIns: boolean;
};

/** The browsers beside the conversations, in which experts try web apps and use pages of sites */
export class Browsers {
  readonly #options: Options;
  readonly #shared: Shared;
  readonly #browsers = new Map<string, Browser>();

  constructor(options: Options) {
    this.#options = options;
    this.#shared = { openView: options.openView, own: options.own, hasSignIns: false };
  }

  /** Starts the server of a web app and opens it, in place of the one before. Returns null if the user declines. */
  start(chatId: string, start: Start): Promise<Look | null> {
    return this.#of(chatId).start(start);
  }

  /** Takes the steps one after another, until one fails. */
  use(chatId: string, use: Use): Promise<Look> {
    return this.#of(chatId).use(use);
  }

  /** Does what the user wants, also while the expert is at work. */
  async wish(chatId: string, wish: BrowserWish): Promise<void> {
    await this.#of(chatId).wish(wish);
  }

  /** Lets the user name a part of a page by pressing it. null if they don't */
  async pick(chatId: string, tab: string, signal: AbortSignal): Promise<PagePart | null> {
    return this.#of(chatId).pick(tab, signal);
  }

  /** What the user can see of it now. null if nothing is open */
  viewOf(chatId: string): BrowserView | null {
    return this.#browsers.get(chatId)?.view ?? null;
  }

  /** What a page of the web app looked like when the agent got it with this number */
  pictureOf(chatId: string, number: number): Buffer | undefined {
    return this.#browsers.get(chatId)?.pictures.get(number);
  }

  /** What the server of its web app has said lately */
  logOf(chatId: string): string {
    return this.#of(chatId).log;
  }

  /** Called when a reply ends. Nobody waits for the page then. */
  rest(chatId: string): void {
    this.#browsers.get(chatId)?.rest();
  }

  /** Called when a conversation is deleted. */
  async close(chatId: string): Promise<void> {
    const browser = this.#browsers.get(chatId);
    this.#browsers.delete(chatId);
    await browser?.close();
  }

  async stop(): Promise<void> {
    await Promise.all([...this.#browsers.keys()].map((id) => this.close(id)));
  }

  #of(chatId: string): Browser {
    const { onChange, isAtWork } = this.#options;
    const found = this.#browsers.get(chatId);
    const browser = found ?? new Browser(this.#shared, (view) => onChange(chatId, view), () => isAtWork(chatId));
    this.#browsers.set(chatId, browser);
    return browser;
  }
}

const NOTHING_OPEN = "Nothing is open. Take the step open first, such as: open https://example.com";
const APP_OVER = "The web app doesn't run any more. Call start_web_app again";

/** What stands in a tab: the page of a site, or a web app with its server */
class Tab {
  readonly id = randomUUID();
  page: WebPage | undefined;
  /** What it is about to open, until the page is there */
  opening = "";
  /** Set for a web app. What was started last, for the user to start it again */
  app: { start: Start; server?: WebServer; lastLog: string; ended?: string } | undefined;
  /** Whether the user has done something here that the agent hasn't seen yet */
  touched = false;
  /** Whether it is the user's, so that it stays until they close it */
  isKept = false;
  unused: NodeJS.Timeout | undefined;

  get view(): BrowserTab {
    const { url, title, problem, canGoBack, canGoForward } = this.page?.place ?? NOWHERE;
    return {
      id: this.id,
      page: this.page?.id ?? null,
      webApp: this.app?.start.name ?? null,
      server: this.app?.server?.address ?? null,
      url: this.opening || url,
      title: this.opening ? "" : title,
      problem,
      canGoBack,
      canGoForward,
      width: this.page?.width ?? null,
    };
  }
}

const NOWHERE = { url: "", title: "", problem: null, canGoBack: false, canGoForward: false };

/** The browser beside one conversation */
class Browser {
  readonly #shared: Shared;
  readonly #onChange: (view: BrowserView | null) => void;
  readonly #isAtWork: () => boolean;
  readonly #closing = new AbortController();
  /** The latest ones of the web app, counted from 1 */
  readonly pictures = new Map<number, Buffer>();
  #tabs: Tab[] = [];
  /** What the user looks at */
  #front: Tab | undefined;
  /** Where the agent is during a reply. It begins with the one that the user looks at. */
  #at: Tab | undefined;
  /** Whether the user has chosen what to look at during this reply. It then doesn't follow the agent. */
  #isChosen = false;
  /** The sites that the agent may read until the reply ends */
  readonly #granted = new Set<string>();
  /** What was called last. A model can call several tools at once */
  #last: Promise<unknown> = Promise.resolve();
  /** A tab that a page is opening */
  #opening: Promise<unknown> | undefined;
  #step: BrowserStep | null = null;
  /** Set while the user has the page and the agent has to wait. Ends when they give it back */
  #taken: PromiseWithResolvers<void> | undefined;
  /** Whether the agent waits for the user to sign in */
  #isSigningIn = false;

  constructor(shared: Shared, onChange: (view: BrowserView | null) => void, isAtWork: () => boolean) {
    this.#shared = shared;
    this.#onChange = onChange;
    this.#isAtWork = isAtWork;
  }

  get view(): BrowserView | null {
    if (this.#tabs.length === 0) return null;
    return {
      tabs: this.#tabs.map(({ view }) => view),
      front: (this.#front ?? this.#tabs[0]!).id,
      at: this.#at?.id ?? null,
      step: this.#step,
      taken: this.#taken !== undefined,
    };
  }

  get log(): string {
    const { server, lastLog } = this.#app?.app ?? {};
    return server?.log ?? lastLog ?? "";
  }

  get #app(): Tab | undefined {
    return this.#tabs.find(({ app }) => app);
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.#last.then(() => {
      this.#closing.signal.throwIfAborted();
      return work();
    });
    this.#last = turn.catch(() => {});
    return turn.finally(() => this.#show({ step: null }));
  }

  start(start: Start): Promise<Look | null> {
    return this.#inTurn(async () => {
      await this.#endApp(this.#app);
      const sandboxed = await WebServer.hasSandbox();
      if (!sandboxed && !(await start.confirm())) return null;
      const tab = this.#app ?? this.#add(new Tab());
      this.#goTo(tab);
      await this.#run(tab, start, sandboxed);
      return this.#look({ confirm: start.confirm });
    });
  }

  use({ steps, signal = this.#closing.signal, ...wanted }: Use): Promise<Look> {
    return this.#inTurn(async () => {
      /** The site where the user has allowed all steps of this call */
      let allowed: string | null = null;
      for (const [index, step] of steps.entries()) {
        await this.#untilFree(signal);
        // For whoever goes elsewhere first, it doesn't matter what the user has done here.
        const isLeaving = index === 0 && ["open", "tab"].includes(splitStep(step).action);
        if (!isLeaving && this.#hasChanged()) {
          const skipped = index === 0 ? "None of the steps was taken" : `The steps from "${step}" on were not taken`;
          return this.#lookAfter(`The user has used the page. ${skipped}`, wanted);
        }
        try {
          allowed = await this.#take(steps.slice(index), allowed, wanted);
        } catch (error) {
          const skipped = index + 1 < steps.length ? ". The steps after it were not taken" : "";
          return this.#lookAfter(`Failed at "${step}": ${(error as Error).message}${skipped}`, wanted);
        }
      }
      await this.#untilFree(signal);
      if (this.#hasChanged()) return this.#lookAfter("The user has used the page", wanted);
      return this.#look(wanted);
    });
  }

  async wish(wish: BrowserWish): Promise<void> {
    if (wish.do === "give") return this.#give();
    if (wish.do === "open") return this.#openForUser(wish.tab, wish.address);
    const tab = this.#tabs.find(({ id }) => id === wish.tab);
    if (!tab) throw new UserError("browser-tab-closed", undefined, 409);
    if (wish.do === "show") {
      this.#isChosen = true;
      this.#front = tab;
      return this.#show();
    }
    if (wish.do === "close") return this.#shut(tab);
    if (wish.do === "start") return this.#startAgain(tab);
    if (wish.do === "stop") {
      this.#give();
      return this.#endApp(tab, "The user has stopped the web app");
    }
    const { page } = tab;
    if (!page) throw new UserError("browser-tab-closed", undefined, 409);
    if (wish.do === "width") return page.resize(wish.width);
    this.#touch(tab);
    if (wish.do === "reload") await page.reload();
    if (wish.do === "back") await page.travel(-1);
    if (wish.do === "forward") await page.travel(1);
  }

  pick(id: string, signal: AbortSignal): Promise<PagePart | null> {
    const page = this.#tabs.find((tab) => tab.id === id)?.page;
    if (!page) throw new UserError("browser-tab-closed", undefined, 409);
    return page.pick(signal);
  }

  /** Called when a reply ends. The next one begins with what the user looks at then, and has to ask anew. */
  rest(): void {
    this.#at = undefined;
    this.#isChosen = false;
    this.#granted.clear();
    this.#give();
  }

  async close(): Promise<void> {
    this.#closing.abort(new Error("The conversation was closed"));
    this.#give();
    for (const { page } of this.#tabs) page?.close();
    await this.#last;
    await this.#opening;
    await Promise.all(this.#tabs.map((tab) => this.#shut(tab)));
  }

  /**
   * Takes the first of these steps. On the page of a site, the user or the judge allows it before, unless it only
   * looks around: once for all steps that follow there. Returns the site for which that is so then.
   */
  async #take(steps: string[], allowed: string | null, { confirm }: Wanted): Promise<string | null> {
    const step = steps[0]!;
    const { action, rest } = splitStep(step);
    if (action === "open") {
      await this.#openForAgent(rest, confirm);
      return null;
    }
    if (action === "tab") {
      const tab = this.#tabs[Number(rest) - 1];
      if (!tab) throw new Error("There is no such tab");
      this.#goTo(tab);
      return null;
    }
    const tab = this.#current;
    if (action === "signin") {
      await this.#signIn(tab, confirm);
      return null;
    }
    const page = this.#pageOf(tab);
    if (!tab.app) {
      await this.#mayRead(tab, confirm);
      const { site } = page;
      if (site !== allowed) {
        const does = await deedsOf(page, steps);
        // The steps that only look around don't use up what is allowed for the others.
        if (does.length > 0 && !(await confirm({ kind: "browser", site, url: page.place.url, does }))) {
          throw new Error("The user declined");
        }
        if (does.length > 0) allowed = site;
      }
    }
    await page.do(step, (step) => this.#show({ step }));
    // A page can open another one in a tab of its own, which is what the agent wants to see then.
    await this.#opening;
    return allowed;
  }

  get #current(): Tab {
    const tab = this.#at ?? this.#front;
    if (!tab) throw new Error(NOTHING_OPEN);
    this.#at = tab;
    return tab;
  }

  /** The page of a tab. Throws why there is none. */
  #pageOf(tab: Tab): WebPage {
    if (tab.page) return tab.page;
    throw new Error([tab.app?.ended, APP_OVER].filter(Boolean).join("\n"));
  }

  async #openForAgent(written: string, confirm: Wanted["confirm"]): Promise<void> {
    const here = this.#at ?? this.#front;
    const app = [here, this.#app].find((tab) => tab?.app && tab.page?.has(written));
    if (app) {
      this.#goTo(app);
      this.#show({ step: { kind: "open", on: written } });
      return app.page!.open(written);
    }
    // On the page of a site, "/orders" is a page of the same site.
    const base = written.startsWith("/") && here && !here.app ? here.page?.place.url : undefined;
    const url = toAddress(base ? new URL(written, base).href : written, this.#shared.own());
    if (!url) throw new Error("There is no such address. Write it as https://example.com/page");
    if (!(await confirm({ kind: "browser", site: url.host, url: url.href, signedIn: this.#shared.hasSignIns }))) {
      throw new Error(`The user doesn't want you to use ${url.host}`);
    }
    this.#granted.add(url.host);
    // What the user has open stays as it is.
    const tab = here && !here.app && !here.isKept ? here : this.#add(new Tab());
    this.#goTo(tab);
    this.#show({ step: { kind: "open", on: url.host } });
    await this.#visit(tab, url.href);
  }

  /** The user opens any page without a question, also in place of another one. */
  async #openForUser(id: string | null, written: string): Promise<void> {
    const found = this.#tabs.find((tab) => tab.id === id);
    if (found?.app && found.page?.has(written)) {
      this.#touch(found);
      return found.page.open(written).catch(() => {});
    }
    const url = toAddress(written, this.#shared.own());
    if (!url) throw new UserError("browser-no-address", written);
    const tab = found && !found.app ? found : this.#add(new Tab());
    this.#front = tab;
    this.#isChosen = true;
    this.#touch(tab);
    // What is wrong with a page stands in its place.
    await this.#visit(tab, url.href).catch(() => {});
  }

  /** Opens an address in a tab, whatever was there before. */
  async #visit(tab: Tab, url: string): Promise<void> {
    this.#keepOpen(tab);
    tab.opening = url;
    this.#show();
    try {
      await (tab.page?.open(url) ?? this.#openPage(tab, url));
    } finally {
      this.#hasMoved(tab);
    }
  }

  async #openPage(tab: Tab, url: string): Promise<void> {
    const { openView, own } = this.#shared;
    await WebPage.open(openView, { except: own() }, url, {
      onOpen: (page) => {
        // It can be closed again before it is there.
        if (!this.#tabs.includes(tab)) return page.close();
        tab.page = page;
        this.#watch(tab, page);
      },
      onMove: () => tab.page && this.#hasMoved(tab),
    });
  }

  /** Called when a tab shows another page. */
  #hasMoved(tab: Tab): void {
    tab.opening = "";
    this.#show();
  }

  #watch(tab: Tab, page: WebPage): void {
    page.onTouched((signsIn) => {
      if (signsIn && !tab.app) this.#shared.hasSignIns = true;
      this.#touch(tab);
    });
    page.onNewTab((url) => {
      if (!toAddress(url, this.#shared.own())) return;
      const added = this.#add(new Tab(), tab);
      added.isKept = tab.isKept;
      if (this.#at === tab) this.#at = added;
      if (this.#front === tab) this.#front = added;
      this.#opening = this.#visit(added, url).catch(() => {});
    });
    this.#show();
  }

  /** Only the user signs in, and the agent sees the page once they say that they have. */
  async #signIn(tab: Tab, confirm: Wanted["confirm"]): Promise<void> {
    const page = this.#pageOf(tab);
    if (tab.app) throw new Error("This is for the pages of sites. Sign in to the web app yourself");
    await this.#mayRead(tab, confirm);
    this.#isSigningIn = true;
    this.#show({ step: { kind: "signin", on: page.site } });
    const hasSignedIn = await confirm({ kind: "signIn", site: page.site }).finally(() => (this.#isSigningIn = false));
    if (!hasSignedIn) throw new Error("The user doesn't sign in there");
    this.#shared.hasSignIns = true;
    this.#granted.add(page.site);
    tab.touched = false;
  }

  /** Whether the agent may see what is on the page. It can have come to another site through a link. */
  async #mayRead(tab: Tab, confirm: Wanted["confirm"]): Promise<void> {
    const { site, place } = this.#pageOf(tab);
    // There is nothing to see of a page that didn't open.
    if (tab.app || !site || place.problem || this.#granted.has(site)) return;
    if (!(await confirm({ kind: "browser", site, url: place.url, signedIn: this.#shared.hasSignIns }))) {
      throw new Error(`The page is at ${site}, and the user doesn't want you to use that`);
    }
    this.#granted.add(site);
  }

  /** The user does without the sandbox by starting it themselves where there is none. */
  async #startAgain(tab: Tab): Promise<void> {
    await this.#inTurn(async () => {
      if (tab.page || !tab.app) return;
      const signal = this.#closing.signal;
      await this.#run(tab, { ...tab.app.start, signal }, await WebServer.hasSandbox());
      tab.touched = true;
      this.#keepOpen(tab);
    }).catch((error: Error) => {
      if (tab.app) tab.app.lastLog = error.message;
      throw new UserError("web-app-not-started");
    });
  }

  async #run(tab: Tab, start: Start, sandboxed: boolean): Promise<void> {
    const { command, path, directory, visible, signal } = start;
    tab.app = { start, lastLog: "" };
    this.#show({ step: { kind: "start", on: "" } });
    const signals = AbortSignal.any([signal, this.#closing.signal]);
    const server = await WebServer.start(command, { directory, view: visible, sandboxed, signal: signals });
    try {
      signals.throwIfAborted();
      const page = await WebPage.open(this.#shared.openView, { only: server.address }, path, { onMove: () => this.#show() });
      if (!this.#tabs.includes(tab)) {
        page.close();
        throw new Error("The user has closed the tab");
      }
      Object.assign(tab, { page, touched: false });
      tab.app.server = server;
      this.#watch(tab, page);
      server.onEnd(() => tab.app?.server === server && void this.#checkServer(tab));
    } catch (error) {
      await server.stop();
      throw error;
    }
  }

  /** The user does something in a tab, so it is theirs if the agent is at work there. */
  #touch(tab: Tab): void {
    tab.touched = true;
    tab.isKept = true;
    this.#keepOpen(tab);
    if (!this.#taken && !this.#isSigningIn && tab === this.#at && this.#isAtWork()) this.#taken = Promise.withResolvers();
    this.#show();
  }

  #give(): void {
    this.#taken?.resolve();
    this.#taken = undefined;
    this.#show();
  }

  /** Waits until the user gives the page back. */
  async #untilFree(signal: AbortSignal): Promise<void> {
    if (!this.#taken) return;
    const stopped = Promise.withResolvers<never>();
    const onStop = () => stopped.reject(signal.reason);
    signal.addEventListener("abort", onStop, { once: true });
    if (signal.aborted) onStop();
    await Promise.race([this.#taken.promise, stopped.promise]).finally(() => signal.removeEventListener("abort", onStop));
  }

  /** Whether the user has done something where the agent wants to go on, since it was last told */
  #hasChanged(): boolean {
    const tab = this.#at ?? this.#front;
    if (!tab?.touched) return false;
    tab.touched = false;
    return true;
  }

  async #lookAfter(what: string, wanted: Wanted): Promise<Look> {
    const look = await this.#look(wanted).catch(({ message }: Error) => {
      // A step can have failed for the same reason, or nothing has opened yet.
      const isKnown = this.#tabs.length === 0 || what.includes(message);
      throw new Error(isKnown ? what : `${what}\n\n${message}`);
    });
    return { ...look, text: `${what}\n\n${look.text}` };
  }

  async #look({ part, picture, confirm }: Wanted): Promise<Look> {
    const tab = this.#current;
    await this.#checkServer(tab);
    const page = this.#pageOf(tab);
    await this.#mayRead(tab, confirm);
    this.#keepOpen(tab);
    this.#show({ step: { kind: "look", on: "" } });
    const text = await page.read(part);
    const seen = picture ? await page.picture() : undefined;
    const number = tab.app && (await this.#keepPicture(page, seen));
    const messages = page.takeMessages();
    const log = tab.app?.server?.takeLog();
    return {
      text: [
        this.#tabs.length > 1 && this.#describeTabs(tab),
        text,
        messages.length > 0 && `The page said:\n${messages.join("\n")}`,
        log && `The server said:\n${log}`,
        number && `This was picture ${number}.`,
      ].filter(Boolean).join("\n\n"),
      picture: seen,
      site: tab.app ? undefined : page.site,
    };
  }

  /** Returns the number of what the page looks like. The system can refuse a picture, and the work goes on without it. */
  async #keepPicture(page: WebPage, seen?: Buffer): Promise<number | undefined> {
    const picture = seen ?? (await page.picture().catch(() => undefined));
    if (!picture?.length) return undefined;
    const number = ([...this.pictures.keys()].at(-1) ?? 0) + 1;
    this.pictures.set(number, picture);
    this.pictures.delete(number - MOST_PICTURES);
    return number;
  }

  /** Without the titles, because the user can have opened some of them for themselves. */
  #describeTabs(open: Tab): string {
    const names = this.#tabs.map((tab, index) => {
      const name = tab.app?.start.name ?? tab.page?.site ?? "empty";
      return `${index + 1} ${name}${tab === open ? " (this one)" : ""}`;
    });
    return `Tabs: ${names.join(", ")}`;
  }

  /** Stops the server if it has ended by itself, or if others reach it. */
  async #checkServer(tab: Tab): Promise<void> {
    const server = tab.app?.server;
    if (!server) return;
    const reason = await server.check().then(() => null, ({ message }: Error) => message);
    if (reason === null) return;
    await this.#endApp(tab, [`The server is stopped. ${reason}`, server.takeLog()].filter(Boolean).join("\n"));
  }

  /** Counts a use. While the user looks at a page, it is in use, and what they have opened stays anyway. */
  #keepOpen(tab: Tab): void {
    clearTimeout(tab.unused);
    const end = () => {
      if (tab.page?.isShown) this.#keepOpen(tab);
      else void this.#inTurn(async () => (tab.app ? this.#endApp(tab) : !tab.isKept && this.#shut(tab))).catch(() => {});
    };
    tab.unused = setTimeout(end, UNUSED_LIMIT_MS).unref();
  }

  /** Stops the server. The tab stays, to start it again. `reason` is what the agent hears if it still wants to use it. */
  async #endApp(tab: Tab | undefined, reason?: string): Promise<void> {
    if (!tab?.app) return;
    clearTimeout(tab.unused);
    const { page, app } = tab;
    const { server } = app;
    app.ended = reason;
    if (!server) return;
    app.lastLog = server.log;
    app.server = undefined;
    tab.page = undefined;
    page?.close();
    this.#show();
    await server.stop();
  }

  /** Puts a new tab behind another one, or at the end. */
  #add(tab: Tab, before?: Tab): Tab {
    const at = before ? this.#tabs.indexOf(before) + 1 : this.#tabs.length;
    this.#tabs = this.#tabs.toSpliced(at, 0, tab);
    return tab;
  }

  /** The agent goes to a tab, and the user sees that unless they look at another one. */
  #goTo(tab: Tab): void {
    this.#at = tab;
    if (!this.#isChosen) this.#front = tab;
    this.#show();
  }

  async #shut(tab: Tab): Promise<void> {
    const at = this.#tabs.indexOf(tab);
    if (at < 0) return;
    clearTimeout(tab.unused);
    this.#tabs = this.#tabs.filter((other) => other !== tab);
    if (this.#at === tab) {
      this.#at = undefined;
      this.#give();
    }
    if (this.#front === tab) this.#front = this.#tabs[at] ?? this.#tabs.at(-1);
    const { page } = tab;
    await this.#endApp(tab);
    page?.close();
    this.#show();
  }

  /** Tells the views what there is to see now. */
  #show(change: { step?: BrowserStep | null } = {}): void {
    if (change.step !== undefined) this.#step = change.step;
    if (!this.#closing.signal.aborted) this.#onChange(this.view);
  }
}

/** What the steps that follow on this page may change there. Those that only look around are left out. */
async function deedsOf(page: WebPage, steps: string[]): Promise<Deed[]> {
  const end = steps.findIndex((step) => LEAVES.has(splitStep(step).action));
  const here = end < 0 ? steps : steps.slice(0, end);
  const [first, ...others] = here;
  const deed = await page.deedOf(first!);
  if (!deed) return [];
  const later = await Promise.all(others.map((step) => page.deedOf(step).catch(() => writtenDeed(step))));
  return [deed, ...later.filter((one) => one !== null)];
}

const LEAVES = new Set(["open", "tab", "signin"]);

/** What a step says about something that isn't on the page yet */
function writtenDeed(step: string): Deed | null {
  const { action, rest } = splitStep(step);
  if (action !== "press" && action !== "type") return null;
  const [, on = "", text] = action === "type" ? (/^(\d+)\s?(.*)$/s.exec(rest) ?? []) : [, rest];
  return { kind: action, on, ...(text !== undefined && { text }) };
}

/**
 * Reads an address as people write it. null for one that isn't of a page, or is that of the app itself:
 * a page of it could answer the questions of the app.
 */
export function toAddress(written: string, own: string): URL | null {
  const text = written.trim();
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${isLocal(text.split(/[/:]/)[0]!) ? "http" : "https"}://${text}`);
  if (!url || /^\/|\s/.test(text) || !/^https?:$/.test(url.protocol)) return null;
  // What has no dot is a word rather than a computer, unless there is more to it.
  if (!/[.:/]/.test(text) && !isLocal(url.hostname)) return null;
  return isOwn(url, own) ? null : url;
}
