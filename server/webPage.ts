import { setTimeout as sleep } from "node:timers/promises";
import { type WebAppStep, webAppSteps } from "../shared/chat.ts";
import { type AXNode, describePage } from "./pageText.ts";

/** A page in a browser, which is operated by the protocol of the developer tools of Chrome */
export type View = {
  /** Names it for the window that shows it to the user */
  id: string;
  /** Whether the user sees it at the moment */
  readonly isShown: boolean;
  send<T = unknown>(method: string, params?: object): Promise<T>;
  /** Called with everything that the protocol reports */
  on(listener: (method: string, params: unknown) => void): void;
  /** Called when the user presses or types something on the page */
  onTouched(listener: () => void): void;
  /** Makes the page as wide as this. null for the usual width, or that of the place where the user sees it */
  resize(width: number | null): Promise<void>;
  /** What the page looks like, as a PNG */
  picture(): Promise<Buffer>;
  close(): void;
};

/** Opens an empty page that reaches only the server at this address. The desktop app has it, see desktop/view.ts */
export type OpenView = (address: string) => Promise<View>;

/** How long a page has to load, and to come to rest after something was done on it */
const LOAD_LIMIT_MS = 30_000;
const REST_LIMIT_MS = 5000;
/** How long a page has to answer the app */
const ANSWER_LIMIT_MS = 10_000;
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
  "Network.loadingFailed": { requestId: string };
  "Log.entryAdded": { entry: { level: string; text: string; url?: string } };
  "Inspector.targetCrashed": object;
};

/** Where a page is, and where it can go from there */
export type Whereabouts = { path: string; canGoBack: boolean; canGoForward: boolean };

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
const MODIFIERS: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** A page that an expert reads and operates */
export class WebPage {
  readonly #view: View;
  readonly #address: string;
  /** The requests that have no answer yet, and which loading of the page each belongs to */
  readonly #requests = new Map<string, string>();
  /** The frames that are loading */
  readonly #loading = new Set<string>();
  #messages: string[] = [];
  #place: Whereabouts = { path: "/", canGoBack: false, canGoForward: false };
  #width: number | null = null;
  readonly #onMove: () => void;
  readonly #closed = new AbortController();

  private constructor(view: View, address: string, onMove: () => void) {
    this.#view = view;
    this.#address = address;
    this.#onMove = onMove;
    view.on((method, params) => this.#note(method as keyof Reported, params));
  }

  /** `onMove` is called when the page is somewhere else, or as wide as something else. */
  static async open(openView: OpenView, address: string, path: string, onMove = () => {}): Promise<WebPage> {
    const page = new WebPage(await openView(address), address, onMove);
    try {
      for (const domain of ["Page", "Runtime", "Network", "Log", "DOM", "Overlay"]) await page.#send(`${domain}.enable`);
      // Otherwise a page that nobody looks at has no focus.
      await page.#send("Emulation.setFocusEmulationEnabled", { enabled: true });
      await page.#send("Page.addScriptToEvaluateOnNewDocument", { source: ANSWER_DIALOGS });
      await page.#go(path);
      return page;
    } catch (error) {
      page.close();
      throw error;
    }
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

  /** Whether a path or an address leads to a page of this web app */
  has(path: string): boolean {
    return URL.parse(path || "/", this.#address)?.origin === this.#address;
  }

  /** Called when the user presses or types something on it */
  onTouched(listener: () => void): void {
    this.#view.onTouched(listener);
  }

  /**
   * Does what a step says, such as `press 12`, and tells `say` in words what that is. Throws the
   * reason if it can't.
   */
  async do(step: string, say: (step: WebAppStep) => void = () => {}): Promise<void> {
    const [, action = "", rest = ""] = /^(\S+)\s*(.*)$/s.exec(step.trim()) ?? [];
    const kind = webAppSteps.find((one) => one === action);
    if (kind && kind !== "press") say({ kind, on: kind === "type" ? rest.replace(/^\d+\s?/, "") : rest });
    switch (action) {
      case "open":
        return this.#go(rest);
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
        const [, number, text = ""] = /^(\d+)\s?(.*)$/s.exec(rest) ?? [];
        if (!number) throw new Error("Say where to type, such as: type 12 some text");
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
        throw new Error(`There is no step "${action}", only open, press, type, key, wait and width`);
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
    const about = `${address.replace(this.#address, "")} "${title}"${parts > 1 ? `, part ${part} of ${parts}` : ""}`;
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

  /** Opens another page of the web app, as the user has written it. */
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
    if (!this.has(path)) throw new Error("Only pages of this web app can be opened, such as: open /orders");
    const url = new URL(path || "/", this.#address).href;
    const { errorText } = await this.#send<{ errorText?: string }>("Page.navigate", { url }, LOAD_LIMIT_MS);
    if (errorText) throw new Error(`${path} didn't open: ${errorText}`);
    await this.#rest(LOAD_LIMIT_MS);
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
    const end = Date.now() + limit;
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
  async #send<T>(method: string, params?: object, limit = ANSWER_LIMIT_MS): Promise<T> {
    this.#closed.signal.throwIfAborted();
    const answer = Promise.withResolvers<T>();
    const late = () => answer.reject(new Error("The page doesn't answer. Something in it may never end"));
    const timer = setTimeout(late, limit);
    this.#view.send<T>(method, params).then(answer.resolve, answer.reject);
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

  #note<M extends keyof Reported>(method: M, params: unknown): void {
    const is = <N extends keyof Reported>(name: N, _: unknown): _ is Reported[N] => (method as string) === name;
    if (is("Page.frameStartedLoading", params)) this.#loading.add(params.frameId);
    else if (is("Page.frameStoppedLoading", params)) this.#loading.delete(params.frameId);
    else if (is("Runtime.consoleAPICalled", params)) {
      if (!["log", "warning", "error", "assert"].includes(params.type)) return;
      this.#say(`${params.type}: ${params.args.map(({ value, description }) => String(value ?? description ?? "")).join(" ")}`);
    } else if (is("Runtime.exceptionThrown", params)) {
      const { text, exception } = params.exceptionDetails;
      this.#say(`error: ${exception?.description ?? text}`);
    } else if (is("Log.entryAdded", params)) {
      const { level, text, url = "" } = params.entry;
      // Chrome asks for this by itself.
      if (level !== "error" || url.endsWith("/favicon.ico")) return;
      const reason = text.replace("net::ERR_NETWORK_ACCESS_REVOKED", "This browser reaches only the server of the app");
      this.#say(`error: ${reason}${url && !text.includes(url) ? ` (${url.replace(this.#address, "")})` : ""}`);
    } else if (is("Page.frameNavigated", params)) this.#navigated(params.frame);
    else if (is("Page.navigatedWithinDocument", params)) void this.#locate();
    else if (is("Network.requestWillBeSent", params)) {
      if (params.type !== "EventSource") this.#requests.set(params.requestId, params.loaderId);
    } else if (is("Network.loadingFinished", params)) this.#requests.delete(params.requestId);
    else if (is("Network.loadingFailed", params)) this.#requests.delete(params.requestId);
    else if (is("Inspector.targetCrashed", params)) this.#say("error: The page has crashed. Open it again");
  }

  /** Nobody says what became of the requests and frames of the page before. */
  #navigated({ id, parentId, loaderId, unreachableUrl }: Reported["Page.frameNavigated"]["frame"]): void {
    if (parentId !== undefined) return;
    for (const [request, loader] of this.#requests) if (loader !== loaderId) this.#requests.delete(request);
    for (const frame of this.#loading) if (frame !== id) this.#loading.delete(frame);
    void this.#locate();
    if (unreachableUrl) this.#say(`error: ${unreachableUrl} can't be opened, because this browser reaches only the server of the app. The page is empty now`);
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
      path: entries[currentIndex]!.url.replace(this.#address, ""),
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

type History = { currentIndex: number; entries: { id: number; url: string }[] };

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
  const text = this.innerText?.trim() || this.ariaLabel || this.labels?.[0]?.innerText || this.title || this.alt || "";
  return text.replace(/\\s+/g, " ").trim().slice(0, 60);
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
