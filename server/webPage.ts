import { setTimeout as sleep } from "node:timers/promises";
import { type BrowserStep, browserSteps, type Deed } from "../shared/chat.ts";
import type { PagePart } from "../shared/inquiries.ts";
import { type AXNode, describePage } from "./pageText.ts";

/** A page in a browser, which is operated by the protocol of the developer tools of Chrome */
export type View = {
  /** Names it for the window that shows it to the user */
  id: string;
  /** Whether the user sees it at the moment */
  readonly isShown: boolean;
  /** `frame` names a frame of another site, which the protocol treats like a page of its own */
  send<T = unknown>(method: string, params?: object, frame?: string): Promise<T>;
  /** Called with everything that the protocol reports */
  on(listener: (method: string, params: unknown, frame?: string) => void): void;
  /** Called when the user presses or types something on the page. `signsIn` says that it is a password */
  onTouched(listener: (signsIn: boolean) => void): void;
  /** Called when the page wants to open another one in a tab of its own */
  onNewTab(listener: (url: string) => void): void;
  /** Called when the page has another title */
  onTitle(listener: () => void): void;
  /** Called when the page asks something in a window. false declines it, and null leaves it to the user */
  onDialog(listener: (dialog: Dialog) => false | null): void;
  /** Makes the page as wide as this. null for the usual width, or that of the place where the user sees it */
  resize(width: number | null): Promise<void>;
  /** What the page looks like, as a PNG */
  picture(): Promise<Buffer>;
  close(): void;
};

export type Dialog = { kind: "alert" | "confirm"; text: string };

/** What a page reaches: only the server of a web app, or everything except for the app itself */
export type Reach = { only: string } | { except: string };

/** Opens an empty page. The desktop app has it, see desktop/view.ts */
export type OpenView = (reach: Reach) => Promise<View>;

/** `onOpen` is called before the page loads, and `onMove` when it is somewhere else, or as wide as something else */
type Listeners = { onOpen?: (page: WebPage) => void; onMove?: () => void };

/** How long a page has to load, and to come to rest after something was done on it */
const LOAD_LIMIT_MS = 30_000;
const REST_LIMIT_MS = 5000;
/** How long a page has to answer the app */
const ANSWER_LIMIT_MS = 10_000;
/** The same for the page of a site. Many never come to rest, because of what they count and advertise. */
const SITE_LOAD_LIMIT_MS = 15_000;
const SITE_REST_LIMIT_MS = 2000;
/** How long nothing has to happen until a page counts as at rest */
const QUIET_MS = 100;
const LOOK_AGAIN_MS = 25;
/** How long the user sees what is about to be pressed */
const SHOW_MS = 400;
/** How wide a page can be made */
const WIDTHS = { least: 240, most: 3000 };
/** How long to wait for a text at most */
const TEXT_LIMIT_MS = 30_000;
/** Characters of a page that go to the model at once */
const PART_LENGTH = 8000;
/** How many elements say where a part of a page is, and how much of its text goes along */
const MOST_NAMES = 5;
const PART_TEXT_LENGTH = 300;
/** How many messages of a page are kept, and how long each can be */
const MOST_MESSAGES = 15;
const MESSAGE_LENGTH = 400;

type RemoteObject = { objectId?: string; value?: unknown; description?: string };
type Thrown = { text: string; exception?: RemoteObject };
type Outcome = { result: RemoteObject; exceptionDetails?: Thrown };

/** What the protocol reports, as far as it matters here */
type Reported = {
  "Page.frameStartedLoading": { frameId: string };
  "Page.frameStoppedLoading": { frameId: string };
  "Runtime.consoleAPICalled": { type: string; args: RemoteObject[] };
  "Runtime.exceptionThrown": { exceptionDetails: Thrown };
  "Page.frameNavigated": { frame: { id: string; parentId?: string; loaderId: string; unreachableUrl?: string } };
  "Page.navigatedWithinDocument": { frameId: string; url: string };
  "Network.requestWillBeSent": { requestId: string; loaderId: string; type?: string };
  "Network.loadingFinished": { requestId: string };
  "Network.loadingFailed": { requestId: string; type?: string; errorText: string };
  "Log.entryAdded": { entry: { level: string; text: string; url?: string } };
  "Inspector.targetCrashed": object;
  "Target.attachedToTarget": { sessionId: string };
  "Target.detachedFromTarget": { sessionId: string };
  "Overlay.inspectNodeRequested": { backendNodeId: number };
  "Overlay.inspectModeCanceled": object;
};

/** An element that the user has pressed, by its number, and the frame of another site that it is in */
type Picked = { backendNodeId: number; frame: string | undefined };

/** Where a page is, and where it can go from there. `problem` is why it didn't open */
export type Whereabouts = { url: string; title: string; problem: string | null; canGoBack: boolean; canGoForward: boolean };

/** Keys with a name, by their number in Windows, which pages can ask for */
const KEYS: Record<string, { number: number; text?: string }> = {
  Backspace: { number: 8 },
  Tab: { number: 9 },
  Enter: { number: 13, text: "\r" },
  Escape: { number: 27 },
  Space: { number: 32, text: " " },
  PageUp: { number: 33 },
  PageDown: { number: 34 },
  End: { number: 35 },
  Home: { number: 36 },
  ArrowLeft: { number: 37 },
  ArrowUp: { number: 38 },
  ArrowRight: { number: 39 },
  ArrowDown: { number: 40 },
  Delete: { number: 46 },
  F2: { number: 113 },
};
/** These only look around on a page. */
const LOOKING = new Set(["PageUp", "PageDown", "Home", "End", "Tab", "Shift+Tab", "Escape"]);
const MODIFIERS: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** Takes a step such as `press 12` apart. */
export function splitStep(step: string): { action: string; rest: string } {
  const [, action = "", rest = ""] = /^(\S+)\s*(.*)$/s.exec(step.trim()) ?? [];
  return { action, rest };
}

/** A page that an agent reads and operates */
export class WebPage {
  readonly #view: View;
  /** The server of the web app that it belongs to. null for the page of a site */
  readonly #server: string | null;
  /** The requests that have no answer yet, and which loading of the page each belongs to */
  readonly #requests = new Map<string, string>();
  /** The frames that are loading */
  readonly #loading = new Set<string>();
  #messages: string[] = [];
  #place: Whereabouts = { url: "", title: "", problem: null, canGoBack: false, canGoForward: false };
  #mainFrame = "";
  /** Why the page that is open didn't open, and why one didn't last */
  #problem: string | null = null;
  #failure = "ERR_FAILED";
  /** Whether the agent is doing something on it */
  #isOperated = false;
  /** The frames of other sites on it */
  readonly #frames = new Set<string>();
  /** Set while the user is about to name a part of it. Gets what they press, or null for nothing */
  #picking: PromiseWithResolvers<Picked | null> | undefined;
  #width: number | null = null;
  readonly #onMove: () => void;
  readonly #closed = new AbortController();

  private constructor(view: View, reach: Reach, onMove: () => void) {
    this.#view = view;
    this.#server = "only" in reach ? reach.only : null;
    this.#onMove = onMove;
    view.on((method, params, frame) => this.#note(method as keyof Reported, params, frame));
    view.onTitle(() => void this.#locate());
    view.onDialog(({ kind, text }) => {
      if (!this.#isOperated && view.isShown) return null;
      const answer = kind === "alert" ? "OK" : "Cancel. The user can press it themselves";
      this.#say(`The page asked "${text}" and got ${answer}`);
      return false;
    });
  }

  /** `path` is the whole address, except for a page of a web app. */
  static async open(openView: OpenView, reach: Reach, path: string, { onOpen, onMove = () => {} }: Listeners = {}): Promise<WebPage> {
    const page = new WebPage(await openView(reach), reach, onMove);
    try {
      for (const domain of ["Page", "Runtime", "Network", "Log", "DOM", "Overlay"]) await page.#send(`${domain}.enable`);
      // Otherwise a page that nobody looks at has no focus.
      await page.#send("Emulation.setFocusEmulationEnabled", { enabled: true });
      if (page.#server) await page.#send("Page.addScriptToEvaluateOnNewDocument", { source: ANSWER_DIALOGS });
    } catch (error) {
      page.close();
      throw error;
    }
    onOpen?.(page);
    try {
      await page.#go(path);
    } catch (error) {
      // The user sees in its place why a page didn't open.
      if (page.#server) page.close();
      throw error;
    }
    return page;
  }

  get id(): string {
    return this.#view.id;
  }

  /** Whether the user sees it at the moment */
  get isShown(): boolean {
    return this.#view.isShown;
  }

  get place(): Whereabouts {
    return this.#place;
  }

  /** null for the usual one */
  get width(): number | null {
    return this.#width;
  }

  /** The site that it is from, with the port if it isn't the usual one. "" while nothing is open */
  get site(): string {
    return URL.parse(this.#place.url)?.host ?? "";
  }

  /** Whether a path or an address leads to a page of this web app */
  has(path: string): boolean {
    if (!this.#server) return false;
    // People leave out the protocol.
    const { origin, host } = new URL(this.#server);
    const address = path.startsWith(host) ? `http://${path}` : path;
    return URL.parse(address || "/", origin)?.origin === origin && /^(https?:|\/|$)/.test(address);
  }

  /** Called when the user presses or types something on it. `signsIn` says that it is a password */
  onTouched(listener: (signsIn: boolean) => void): void {
    this.#view.onTouched((signsIn) => !this.#picking && listener(signsIn));
  }

  /** Called when it wants to open another page in a tab of its own */
  onNewTab(listener: (url: string) => void): void {
    this.#view.onNewTab(listener);
  }

  /**
   * What a step would do that may change something on a site. null if it only looks around or follows a
   * link. Throws the reason if it can't be done.
   */
  async deedOf(step: string): Promise<Deed | null> {
    const { action, rest } = splitStep(step);
    if (action === "key") return LOOKING.has(rest) ? null : { kind: "key", on: rest };
    if (action === "press") {
      const objectId = await this.#find(rest);
      if (await this.#call<boolean>(objectId, IS_LINK)) return null;
      return { kind: "press", on: await this.#call<string>(objectId, NAME) };
    }
    if (action !== "type") return null;
    const { number, text } = splitTyping(rest);
    const objectId = await this.#find(number);
    if (await this.#call<boolean>(objectId, "function () { return this.type === 'password'; }")) {
      throw new Error("Only the user types passwords. Take the step signin to ask them");
    }
    return { kind: "type", on: await this.#call<string>(objectId, NAME), text };
  }

  /**
   * Does what a step says, such as `press 12`, and tells `say` in words what that is. Throws the
   * reason if it can't.
   */
  async do(step: string, say: (step: BrowserStep) => void = () => {}): Promise<void> {
    this.#isOperated = true;
    try {
      await this.#do(step, say);
    } finally {
      this.#isOperated = false;
    }
  }

  /**
   * Lets the user name a part of it by pressing that, which does nothing on the page then. null if they
   * don't. What is under the mouse is marked until then.
   */
  async pick(signal: AbortSignal): Promise<PagePart | null> {
    this.#picking?.resolve(null);
    const picking = Promise.withResolvers<Picked | null>();
    this.#picking = picking;
    const signals = AbortSignal.any([signal, this.#closed.signal]);
    const stop = () => picking.resolve(null);
    signals.addEventListener("abort", stop, { once: true });
    if (signals.aborted) stop();
    try {
      await Promise.all([undefined, ...this.#frames].map((frame) => this.#takePresses(frame, true)));
      const picked = await picking.promise;
      if (!picked) return null;
      const { backendNodeId, frame } = picked;
      const { object } = await this.#send<{ object: RemoteObject }>("DOM.resolveNode", { backendNodeId }, { frame });
      const options = { objectId: object.objectId, functionDeclaration: DESCRIBE_PART, returnByValue: true };
      const found = await this.#send<Outcome>("Runtime.callFunctionOn", options, { frame });
      return { page: this.#place.url, ...(valueOf(found) as Omit<PagePart, "page">) };
    } finally {
      signals.removeEventListener("abort", stop);
      if (this.#picking === picking) await this.#endPicking();
    }
  }

  async #endPicking(): Promise<void> {
    this.#picking?.resolve(null);
    this.#picking = undefined;
    await Promise.all([undefined, ...this.#frames].map((frame) => this.#takePresses(frame, false))).catch(() => {});
  }

  /** Has Chrome take what is pressed on the page or in one of its frames, and mark what is under the mouse. */
  async #takePresses(frame: string | undefined, isPicking: boolean): Promise<void> {
    const options = isPicking ? { mode: "searchForNode", highlightConfig: HIGHLIGHT } : { mode: "none", highlightConfig: {} };
    const taken = this.#send("Overlay.setInspectMode", options, { frame });
    // A frame can be gone by now.
    await (frame === undefined ? taken : taken.catch(() => {}));
  }

  async #addFrame(frame: string): Promise<void> {
    this.#frames.add(frame);
    for (const domain of ["DOM", "Overlay"]) await this.#send(`${domain}.enable`, {}, { frame });
    if (this.#picking) await this.#takePresses(frame, true);
  }

  async #do(step: string, say: (step: BrowserStep) => void): Promise<void> {
    // Otherwise what the agent presses would be what the user names.
    if (this.#picking) await this.#endPicking();
    const { action, rest } = splitStep(step);
    const kind = browserSteps.find((one) => one === action);
    if (kind && kind !== "press") say({ kind, on: kind === "type" ? rest.replace(/^\d+\s?/, "") : rest });
    switch (action) {
      case "press": {
        const objectId = await this.#find(rest);
        say({ kind: "press", on: /^\d+$/.test(rest) ? await this.#call<string>(objectId, NAME) : rest });
        await this.#press(objectId, rest);
        break;
      }
      case "width":
        await this.resize(rest === "full" ? null : Number(rest));
        break;
      case "type": {
        const { number, text } = splitTyping(rest);
        await this.#type(number, text);
        break;
      }
      case "key":
        await this.#key(rest);
        break;
      case "wait":
        await this.#waitFor(rest);
        break;
      default:
        throw new Error(`There is no step "${action}", only open, press, type, key, wait, width, tab and signin`);
    }
    await this.#rest();
  }

  /** The page in words. A long one comes in parts, which are counted from 1. */
  async read(part = 1): Promise<string> {
    const { nodes } = await this.#send<{ nodes: AXNode[] }>("Accessibility.getFullAXTree");
    const { address, title } = await this.#evaluate<{ address: string; title: string }>(
      "({ address: location.href, title: document.title })",
    );
    const text = describePage(nodes);
    const parts = Math.max(1, Math.ceil(text.length / PART_LENGTH));
    if (part > parts) throw new Error(`The page has only ${parts} parts`);
    const shown = text.slice((part - 1) * PART_LENGTH, part * PART_LENGTH).toWellFormed();
    // Chrome has an address of its own for the page that says why another one didn't open.
    const place = this.#problem ? this.#place.url : address;
    const about = `${this.#shorten(place)} "${title}"${parts > 1 ? `, part ${part} of ${parts}` : ""}`;
    return `${about}\n${shown || "The page is empty"}`;
  }

  picture(): Promise<Buffer> {
    return this.#view.picture();
  }

  /** Makes the page as wide as this, or as wide as usual. Throws if it can't be. */
  async resize(width: number | null): Promise<void> {
    if (width !== null && !(Number.isInteger(width) && width >= WIDTHS.least && width <= WIDTHS.most)) {
      throw new Error(`A page can be ${WIDTHS.least} to ${WIDTHS.most} wide, such as: width 390. Or: width full`);
    }
    await this.#view.resize(width);
    this.#width = width;
    this.#onMove();
  }

  /** Opens another page of the web app, or another address. */
  open(path: string): Promise<void> {
    return this.#go(path);
  }

  reload(): Promise<void> {
    return this.#send("Page.reload");
  }

  /** Goes a page back (-1) or forward (1), if there is one. */
  async travel(by: -1 | 1): Promise<void> {
    const { currentIndex, entries } = await this.#send<History>("Page.getNavigationHistory");
    const entry = entries[currentIndex + by];
    if (entry && isPage(entry)) await this.#send("Page.navigateToHistoryEntry", { entryId: entry.id });
  }

  /** What the page has said and what it couldn't load since the last time */
  takeMessages(): string[] {
    const messages = this.#messages;
    this.#messages = [];
    return messages;
  }

  /** Ends what is in progress on it, too. */
  close(): void {
    if (this.#closed.signal.aborted) return;
    this.#closed.abort(new Error("The page was closed"));
    this.#view.close();
  }

  async #go(path: string): Promise<void> {
    if (this.#server && !this.has(path)) throw new Error("This page is not part of the web app");
    const { host = "" } = URL.parse(this.#server ?? "") ?? {};
    const address = host && path.startsWith(host) ? `http://${path}` : path || "/";
    const url = new URL(address, this.#server ?? undefined).href;
    const { errorText, frameId } = await this.#send<{ errorText?: string; frameId: string }>("Page.navigate", { url }, { limit: LOAD_LIMIT_MS });
    this.#mainFrame = frameId;
    if (errorText) throw new Error(`${path} didn't open: ${errorText}`);
    await this.#rest(LOAD_LIMIT_MS);
  }

  /** Leaves out the server of the web app, which is always the same. */
  #shorten(url: string): string {
    return this.#server ? url.replace(this.#server, "") : url;
  }

  async #press(objectId: string, target: string): Promise<void> {
    await this.#send("DOM.scrollIntoViewIfNeeded", { objectId }).catch(() => {});
    await this.#pointAt(objectId);
    const place = await this.#call<{ x: number; y: number } | { covered: string } | null>(objectId, FIND_PLACE);
    if (place === null) return this.#call(objectId, "function () { this.click(); }");
    if ("covered" in place) throw new Error(`Something else is above ${target}: ${place.covered}`);
    const mouse = (type: string, more?: object) =>
      this.#send("Input.dispatchMouseEvent", { type, ...place, ...more });
    await mouse("mouseMoved");
    await mouse("mousePressed", { button: "left", clickCount: 1 });
    await mouse("mouseReleased", { button: "left", clickCount: 1 });
  }

  /** Replaces what a field holds. */
  async #type(number: string, text: string): Promise<void> {
    const objectId = await this.#find(number);
    await this.#pointAt(objectId);
    const { done, problem } = await this.#call<{ done?: boolean; problem?: string }>(objectId, FILL, text);
    if (problem) throw new Error(problem);
    if (!done) await this.#send("Input.insertText", { text });
  }

  /** Marks an element for a moment if the user looks on. This changes nothing in the page. */
  async #pointAt(objectId: string): Promise<void> {
    if (!this.#view.isShown) return;
    await this.#send("Overlay.highlightNode", { objectId, highlightConfig: HIGHLIGHT });
    await this.#sleep(SHOW_MS);
    await this.#send("Overlay.hideHighlight");
  }

  /** Presses a key, such as `Enter` or `Control+k`. */
  async #key(name: string): Promise<void> {
    const parts = name.split(/(?<=.)\+/);
    const key = parts.pop()!;
    const unknown = parts.find((part) => !(part in MODIFIERS));
    const known = KEYS[key] ?? (key.length === 1 && { number: key.toUpperCase().charCodeAt(0), text: key });
    if (unknown !== undefined || !known) {
      throw new Error(`There is no key "${name}". Known are single characters, ${Object.keys(KEYS).join(", ")}, also with ${Object.keys(MODIFIERS).join("+, ")}+`);
    }
    const modifiers = parts.reduce((sum, part) => sum + MODIFIERS[part]!, 0);
    const isShortcut = parts.some((part) => part !== "Shift");
    const { number: windowsVirtualKeyCode, text } = known;
    const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key;
    const event = { key: key === "Space" ? " " : key, code, windowsVirtualKeyCode, modifiers };
    const isTyped = text !== undefined && !isShortcut;
    await this.#send("Input.dispatchKeyEvent", isTyped ? { type: "keyDown", ...event, text } : { type: "rawKeyDown", ...event });
    await this.#send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  }

  async #waitFor(text: string): Promise<void> {
    if (!text) throw new Error("Say which text to wait for, such as: wait Total");
    const end = Date.now() + TEXT_LIMIT_MS;
    const isThere = () =>
      this.#evaluate<boolean>(`document.body.innerText.includes(${JSON.stringify(text)})`).catch(() => false);
    while (!(await isThere())) {
      if (Date.now() > end) throw new Error(`"${text}" didn't appear within ${TEXT_LIMIT_MS / 1000} seconds`);
      await this.#sleep(QUIET_MS);
    }
  }

  /** The element with this number in the text of the page, or the innermost one with this text */
  async #find(target: string): Promise<string> {
    if (/^\d+$/.test(target)) {
      const find = this.#send<{ object: RemoteObject }>("DOM.resolveNode", { backendNodeId: Number(target) });
      const { object } = await find.catch(() => ({ object: undefined }));
      const isThere = object && (await this.#call<boolean>(object.objectId!, "function () { return this.isConnected; }"));
      if (isThere) return object.objectId!;
      throw new Error(`Nothing on the page has the number ${target} any more`);
    }
    const { result } = await this.#send<Outcome>("Runtime.evaluate", {
      expression: `(${FIND_TEXT})(${JSON.stringify(target)})`,
    });
    if (!target || !result.objectId) throw new Error(`Nothing on the page says "${target}"`);
    return result.objectId;
  }

  get #isLoading(): boolean {
    return this.#loading.size > 0 || this.#requests.size > 0;
  }

  /** Waits until the page has loaded what it needs and doesn't change any more, or for as long as it may take. */
  async #rest(limit = REST_LIMIT_MS): Promise<void> {
    let end = Date.now() + limit;
    if (!this.#server) {
      const last = Date.now() + SITE_LOAD_LIMIT_MS;
      while (this.#loading.has(this.#mainFrame) && Date.now() < last) await this.#sleep(LOOK_AGAIN_MS);
      end = Date.now() + SITE_REST_LIMIT_MS;
    }
    let since = Date.now();
    while (Date.now() < end) {
      if (this.#isLoading) since = Date.now();
      else if (Date.now() - since >= QUIET_MS) {
        // A page that has just begun to load another one can't answer.
        const isQuiet = await this.#evaluate<boolean>(`(${IS_QUIET})(${QUIET_MS})`).catch(() => false);
        if (isQuiet && !this.#isLoading) return;
        since = Date.now();
      }
      await this.#sleep(LOOK_AGAIN_MS);
    }
  }

  /** A page that is busy with itself answers nothing. */
  async #send<T>(method: string, params?: object, { limit = ANSWER_LIMIT_MS, frame }: SendOptions = {}): Promise<T> {
    this.#closed.signal.throwIfAborted();
    const answer = Promise.withResolvers<T>();
    const late = () => answer.reject(new Error("The page doesn't answer. Something in it may never end"));
    const timer = setTimeout(late, limit);
    this.#view.send<T>(method, params, frame).then(answer.resolve, answer.reject);
    return answer.promise.finally(() => clearTimeout(timer));
  }

  #sleep(ms: number): Promise<void> {
    return sleep(ms, undefined, { signal: this.#closed.signal });
  }

  async #evaluate<T>(expression: string): Promise<T> {
    const options = { expression, returnByValue: true, awaitPromise: true };
    return valueOf(await this.#send<Outcome>("Runtime.evaluate", options)) as T;
  }

  async #call<T>(objectId: string, functionDeclaration: string, ...values: unknown[]): Promise<T> {
    const options = { objectId, functionDeclaration, arguments: values.map((value) => ({ value })) };
    const found = await this.#send<Outcome>("Runtime.callFunctionOn", { ...options, returnByValue: true, awaitPromise: true });
    return valueOf(found) as T;
  }

  #note<M extends keyof Reported>(method: M, params: unknown, frame?: string): void {
    const is = <N extends keyof Reported>(name: N, _: unknown): _ is Reported[N] => (method as string) === name;
    // What a site says to its own people would only cost tokens.
    const isOfSite = this.#server === null;
    if (is("Target.attachedToTarget", params)) this.#addFrame(params.sessionId).catch(() => {});
    else if (is("Target.detachedFromTarget", params)) this.#frames.delete(params.sessionId);
    else if (is("Overlay.inspectNodeRequested", params)) this.#picking?.resolve({ ...params, frame });
    else if (is("Overlay.inspectModeCanceled", params)) this.#picking?.resolve(null);
    // The rest matters only for the page itself.
    else if (frame) return;
    else if (is("Page.frameStartedLoading", params)) this.#loading.add(params.frameId);
    else if (is("Page.frameStoppedLoading", params)) this.#loading.delete(params.frameId);
    else if (is("Runtime.consoleAPICalled", params)) {
      if (isOfSite || !["log", "warning", "error", "assert"].includes(params.type)) return;
      this.#say(`${params.type}: ${params.args.map(({ value, description }) => String(value ?? description ?? "")).join(" ")}`);
    } else if (is("Runtime.exceptionThrown", params)) {
      const { text, exception } = params.exceptionDetails;
      if (!isOfSite) this.#say(`error: ${exception?.description ?? text}`);
    } else if (is("Log.entryAdded", params)) {
      const { level, text, url = "" } = params.entry;
      // Chrome asks for this by itself.
      if (isOfSite || level !== "error" || url.endsWith("/favicon.ico")) return;
      const reason = text.replace("net::ERR_NETWORK_ACCESS_REVOKED", "This browser reaches only the server of the app");
      this.#say(`error: ${reason}${url && !text.includes(url) ? ` (${this.#shorten(url)})` : ""}`);
    } else if (is("Page.frameNavigated", params)) this.#navigated(params.frame);
    else if (is("Page.navigatedWithinDocument", params)) void this.#locate();
    else if (is("Network.requestWillBeSent", params)) {
      if (params.type !== "EventSource") this.#requests.set(params.requestId, params.loaderId);
    } else if (is("Network.loadingFinished", params)) this.#requests.delete(params.requestId);
    else if (is("Network.loadingFailed", params)) {
      this.#requests.delete(params.requestId);
      if (params.type === "Document") this.#failure = params.errorText.replace("net::", "");
    } else if (is("Inspector.targetCrashed", params)) this.#say("error: The page has crashed. Open it again");
  }

  /** Nobody says what became of the requests and frames of the page before. */
  #navigated({ id, parentId, loaderId, unreachableUrl }: Reported["Page.frameNavigated"]["frame"]): void {
    if (parentId !== undefined) return;
    for (const [request, loader] of this.#requests) if (loader !== loaderId) this.#requests.delete(request);
    for (const frame of this.#loading) if (frame !== id) this.#loading.delete(frame);
    this.#mainFrame = id;
    this.#problem = unreachableUrl === undefined ? null : this.#failure;
    void this.#locate();
    if (!unreachableUrl) return;
    const reason = this.#server ? ", because this browser reaches only the server of the app" : "";
    this.#say(`error: ${unreachableUrl} can't be opened${reason}. The page is empty now`);
  }

  async #locate(): Promise<void> {
    let history: History | undefined;
    while (!history && !this.#closed.signal.aborted) {
      // Just after a page has opened, Chrome can still take the one before for the open one, and refuse.
      history = await this.#send<History>("Page.getNavigationHistory").catch(() => undefined);
      if (!history) await this.#sleep(LOOK_AGAIN_MS).catch(() => {});
    }
    if (!history) return;
    const { currentIndex, entries } = history;
    const at = (index: number) => entries[index] !== undefined && isPage(entries[index]);
    this.#place = {
      url: isPage(entries[currentIndex]!) ? entries[currentIndex]!.url : "",
      title: entries[currentIndex]!.title,
      problem: this.#problem,
      canGoBack: at(currentIndex - 1),
      canGoForward: at(currentIndex + 1),
    };
    this.#onMove();
  }

  #say(text: string): void {
    const message = text.length > MESSAGE_LENGTH ? `${text.slice(0, MESSAGE_LENGTH).toWellFormed()}…` : text;
    if (this.#messages.at(-1) !== message) this.#messages = [...this.#messages, message].slice(-MOST_MESSAGES);
  }
}

/** How long an answer may take, and the frame of another site that is asked instead of the page */
type SendOptions = { limit?: number; frame?: string | undefined };

type History = { currentIndex: number; entries: { id: number; url: string; title: string }[] };

function splitTyping(rest: string): { number: string; text: string } {
  const [, number, text = ""] = /^(\d+)\s?(.*)$/s.exec(rest) ?? [];
  if (!number) throw new Error("Say where to type, such as: type 12 some text");
  return { number, text };
}

/** Every view begins with an empty page, which is no place to go back to. */
const isPage = ({ url }: { url: string }) => url !== "about:blank";

const BLUE = { r: 10, g: 132, b: 198 };
const HIGHLIGHT = { contentColor: { ...BLUE, a: 0.2 }, paddingColor: { ...BLUE, a: 0.2 }, borderColor: { ...BLUE, a: 1 } };

function valueOf({ result, exceptionDetails }: Outcome): unknown {
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

// These run in the page, on an element or on the whole of it. They are written as text, because the
// page has no part in the code of the app.

/** The windows of these functions would hold up the page and show up in front of the user. */
const ANSWER_DIALOGS = `(() => {
  const say = console.warn.bind(console);
  const asked = (text, answer) => (say('The page asked "' + text + '" and got OK'), answer);
  window.alert = (text) => asked(text);
  window.confirm = (text) => asked(text, true);
  window.prompt = (text, preset = "") => asked(text, preset);
  window.print = () => say("The page wanted to print");
})()`;

/** What people call an element */
const NAME = `function () {
  const text = this.innerText?.trim() || this.ariaLabel || this.labels?.[0]?.innerText || this.placeholder || this.title || this.alt || "";
  return text.replace(/\\s+/g, " ").trim().slice(0, 60);
}`;

/** Where an element is on the page, and what it says. The parts of a picture stand for the whole of it. */
const DESCRIBE_PART = `function () {
  const part = this.ownerSVGElement ?? (this.nodeType === 1 ? this : this.parentElement);
  const names = [];
  for (let one = part; one && names.length < ${MOST_NAMES}; one = one.parentElement) {
    const { id, localName, classList, parentElement } = one;
    // Others are made up anew with each start of the page.
    const isNamed = /^[a-z][\\w-]*$/i.test(id);
    const alike = [...(parentElement?.children ?? [])].filter((other) => other.localName === localName);
    const classes = [...classList].slice(0, 2).map((name) => "." + CSS.escape(name)).join("");
    const place = alike.length > 1 ? ":nth-of-type(" + (alike.indexOf(one) + 1) + ")" : "";
    names.unshift(localName + (isNamed ? "#" + id : classes + place));
    if (isNamed || one === document.body) break;
  }
  if (self !== top) names.unshift("iframe");
  const text = part.innerText?.trim() || part.ariaLabel || part.labels?.[0]?.innerText || part.placeholder || part.title || part.alt || "";
  return { at: names.join(" > "), text: text.trim().slice(0, ${PART_TEXT_LENGTH}) };
}`;

/** Whether pressing an element only leads to another page, or shows more of this one */
const IS_LINK = `function () {
  if (this.closest("button, input, select, textarea, label, [role=button], [onclick]")) return false;
  const link = this.closest("a[href], summary");
  if (!link || link.localName === "summary") return link !== null;
  return /^https?:$/.test(link.protocol) && !link.hasAttribute("download") && link.getAttribute("href") !== "#";
}`;

/** Where to press an element, what is above it there, or null if it has no place of its own */
const FIND_PLACE = `function () {
  const { x, y, width, height } = this.getBoundingClientRect();
  if (width === 0 || height === 0) return null;
  const place = { x: x + width / 2, y: y + height / 2 };
  const hit = this.getRootNode().elementFromPoint(place.x, place.y);
  const isOwn = !hit || this.contains(hit) || hit.contains(this) || [...(this.labels ?? [])].some((label) => label.contains(hit));
  return isOwn ? place : { covered: hit.outerHTML.slice(0, 200) };
}`;

/** The first element that shows a text. One that says nothing else comes before the others. */
const FIND_TEXT = `function (text) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let holder = null;
  while (walker.nextNode()) {
    const { data, parentElement } = walker.currentNode;
    if (!data.includes(text) || !parentElement.checkVisibility()) continue;
    if (data.trim() === text) return parentElement;
    holder ??= parentElement;
  }
  return holder;
}`;

/** Makes a field ready for a text, or fills it if that needs no keyboard */
const FILL = `function (text) {
  if (this.disabled || this.readOnly) return { problem: "It can't be changed" };
  const set = ({ constructor }) => {
    Object.getOwnPropertyDescriptor(constructor.prototype, "value").set.call(this, text);
    for (const name of ["input", "change"]) this.dispatchEvent(new Event(name, { bubbles: true }));
  };
  if (this instanceof HTMLSelectElement) {
    const option = [...this.options].find((one) => one.label.trim() === text || one.value === text);
    if (!option) return { problem: "It has no such option" };
    text = option.value;
    set(this);
    return { done: true };
  }
  const isInput = this instanceof HTMLInputElement;
  if (isInput && this.type === "file") return { problem: "Files can't be chosen here" };
  if (isInput && ["date", "time", "datetime-local", "month", "week", "color", "range"].includes(this.type)) {
    set(this);
    return this.value === text ? { done: true } : { problem: "It doesn't take this value. It now has " + JSON.stringify(this.value) };
  }
  const takesText = isInput ? !["checkbox", "radio", "button", "submit", "reset", "image"].includes(this.type) : this instanceof HTMLTextAreaElement;
  if (!takesText && !this.isContentEditable) return { problem: "It takes no text" };
  this.focus();
  if (takesText) this.select();
  else getSelection().selectAllChildren(this);
  if (text === "") document.execCommand("delete");
  return { done: text === "" };
}`;

/**
 * Whether nothing changes for a while. What is still to be drawn comes first, or a click would get lost.
 * If the computer draws nothing at the moment, such as with its screen off, that can't be waited for.
 */
const IS_QUIET = `async (quiet) => {
  await new Promise((drawn) => {
    requestAnimationFrame(() => requestAnimationFrame(drawn));
    setTimeout(drawn, 500);
  });
  return new Promise((done) => {
    const watcher = new MutationObserver(() => end(false));
    const end = (isQuiet) => { watcher.disconnect(); done(isQuiet); };
    watcher.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
    setTimeout(end, quiet, true);
  });
}`;
