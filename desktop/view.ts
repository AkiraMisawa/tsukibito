// The pages of the browser beside the conversations, which the user sees and agents can use
import { randomUUID } from "node:crypto";
import {
  BrowserWindow,
  type Debugger,
  dialog,
  type Point,
  type Rectangle,
  type Session,
  session,
  WebContentsView,
} from "electron";
import { isOwn } from "../server/ownAddress.ts";
import type { Dialog, OpenView } from "../server/webPage.ts";

/** How large a page is that nobody sees */
const SIZE = { width: 1280, height: 800 };

/** What Electron calls it when somebody presses a button of the mouse or a key */
const PRESSES = new Set(["mouseDown", "keyDown", "rawKeyDown"]);

/** The pages that are open, by their ids */
const shown = new Map<string, Shown>();

/** A page that is in a window of its own, which stays hidden, until the user looks at it */
class Shown {
  readonly view: WebContentsView;
  readonly #hidden = new BrowserWindow({ show: false, ...SIZE });
  /** Where the user sees it, and in which window */
  #place: { window: BrowserWindow; bounds: Rectangle } | null = null;
  #width: number | null = null;
  /** How many pixels of the screen one of the page has */
  scale = 1;

  constructor(view: WebContentsView) {
    this.view = view;
    this.#hidden.contentView.addChildView(view);
    this.put(null);
  }

  /** Closing the window hides it with all that is in it. */
  get isShown(): boolean {
    return this.#place !== null && this.#place.window.isVisible() && !this.#place.window.isMinimized();
  }

  /** null hides it. */
  put(place: { window: BrowserWindow; bounds: Rectangle } | null): void {
    if ((place?.window ?? this.#hidden) !== (this.#place?.window ?? this.#hidden)) {
      (place?.window ?? this.#hidden).contentView.addChildView(this.view);
    }
    this.#place = place;
    // A page that is about to close can't be arranged any more.
    this.#arrange().catch(() => {});
  }

  resize(width: number | null): Promise<void> {
    this.#width = width;
    return this.#arrange();
  }

  close(): void {
    this.put(null);
    this.view.webContents.close();
    this.#hidden.destroy();
  }

  /** A narrow page stands in the middle of its place. One that is wider than its place gets smaller. */
  async #arrange(): Promise<void> {
    const { x, y, width: room, height } = this.#place?.bounds ?? { x: 0, y: 0, ...SIZE };
    const wanted = this.#width ?? room;
    const width = Math.min(wanted, room);
    this.scale = width / wanted;
    this.view.setBounds({ x: x + Math.round((room - width) / 2), y, width, height });
    const { debugger: protocol } = this.view.webContents;
    if (!protocol.isAttached()) return;
    if (this.scale === 1) return protocol.sendCommand("Emulation.clearDeviceMetricsOverride");
    const size = { width: wanted, height: Math.round(height / this.scale) };
    const usual = { deviceScaleFactor: 0, mobile: false };
    await protocol.sendCommand("Emulation.setDeviceMetricsOverride", { ...size, ...usual, scale: this.scale });
  }
}

/** Shows a page at this place of a window, or nowhere if that is null. */
export function placeView(window: BrowserWindow, id: string, bounds: Rectangle | null): void {
  // It can have been closed in the meantime.
  shown.get(id)?.put(bounds && { window, bounds });
}

/** Hides all pages, such as when the window begins anew. */
export function hideViews(): void {
  for (const place of shown.values()) place.put(null);
}

/** What a page looks like, as the address of a picture. null if it was closed */
export async function pictureOf(id: string): Promise<string | null> {
  const found = shown.get(id);
  return found ? (await found.view.webContents.capturePage()).toDataURL() : null;
}

/** What the pages of sites share, so that the user signs in only once. It is forgotten when the app ends. */
function sessionOfSites(own: string): Session {
  const shared = session.fromPartition("browser");
  // Sites get to know Chrome, and nothing about the app.
  shared.setUserAgent(shared.getUserAgent().replace(/ (?!AppleWebKit\/|Chrome\/|Safari\/)[\w.-]+\/[\d.]+(?= )/g, ""));
  // A page of the app itself could answer its questions.
  shared.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: isOwn(new URL(url), own) }));
  return shared;
}

/** For a web app, which gets nothing of this computer, and forgets everything when it is closed */
function sessionOfApp(id: string): Session {
  const created = session.fromPartition(`web-app-${id}`);
  // Chrome keeps to this: what goes elsewhere fails, whether it is a picture, a link or a script.
  created.webRequest.onHeadersReceived(({ responseHeaders }, answer) =>
    answer({ responseHeaders: { ...responseHeaders, "connection-allowlist": ["(response-origin)"] } }),
  );
  return created;
}

/** Asks the user what a page wants to know. Electron would ask for pages that nobody sees, too. */
async function ask({ kind, text }: Dialog, { ok, cancel }: DialogTexts): Promise<boolean> {
  const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]!;
  const buttons = kind === "confirm" ? [ok, cancel] : [ok];
  const { response } = await dialog.showMessageBox(window, { message: text, buttons, defaultId: 0, cancelId: buttons.length - 1 });
  return response === 0;
}

type DialogTexts = { ok: string; cancel: string };

/**
 * Opens a page. That of a web app runs code of a model outside of the sandbox, so it reaches only its
 * server. The page of a site reaches everything but the app.
 */
export const openViewWith = (texts: () => DialogTexts): OpenView => async (reach) => {
  const id = randomUUID();
  const isOfSite = "except" in reach;
  const own = isOfSite ? sessionOfSites(reach.except) : sessionOfApp(id);
  own.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  own.removeAllListeners("will-download");
  own.on("will-download", (event) => event.preventDefault());

  const webPreferences = { session: own, sandbox: true, disableDialogs: !isOfSite, backgroundThrottling: false };
  const view = new WebContentsView({ webPreferences });
  const { webContents } = view;
  let onNewTab = (_url: string) => {};
  webContents.setWindowOpenHandler(({ url }) => {
    if (isOfSite) onNewTab(url);
    // A web app has only one page, so what would open another one leads there.
    else if (URL.parse(url)?.origin === reach.only) void webContents.loadURL(url).catch(() => {});
    return { action: "deny" };
  });
  webContents.on("will-prevent-unload", (event) => event.preventDefault());
  await webContents.loadURL("about:blank");
  webContents.debugger.attach();
  await noticePasswords(webContents.debugger);
  // Otherwise Electron soon draws a page that nobody sees only once in a while, and each step waits for that.
  webContents.beginFrameSubscription(true, () => {});

  const place = new Shown(view);
  shown.set(id, place);
  /** Whether what is pressed next comes from the agent. Electron reports it like what the user presses */
  let isExpected = false;
  const press = async (method: string, params: object) => {
    isExpected = true;
    try {
      return await webContents.debugger.sendCommand(method, params);
    } finally {
      isExpected = false;
    }
  };
  return {
    id,
    get isShown() {
      return place.isShown;
    },
    send: (method, params = {}) => {
      if (!method.startsWith("Input.dispatch")) return webContents.debugger.sendCommand(method, params);
      // Chrome takes the places of the mouse as they are on the screen.
      const { x = 0, y = 0 } = params as Partial<Point>;
      return press(method, method === "Input.dispatchMouseEvent" ? { ...params, x: x * place.scale, y: y * place.scale } : params);
    },
    // What frames of other sites report has a session.
    on: (listener) =>
      void webContents.debugger.on("message", (_event, method, params, session) => session || listener(method, params)),
    onTouched: (listener) => {
      webContents.on("input-event", (_event, { type }) => {
        if (!PRESSES.has(type)) return;
        if (!isExpected) listener(false);
        isExpected = false;
      });
      webContents.debugger.on("message", (_event, method) => method === "Runtime.bindingCalled" && listener(true));
    },
    onNewTab: (listener) => void (onNewTab = listener),
    onTitle: (listener) => void webContents.on("page-title-updated", listener),
    onDialog: (listener) => {
      if (!isOfSite) return;
      // Electron has no public event for this. test/desktop.test.ts notices if this one is gone.
      const dialogs = webContents as unknown as Dialogs;
      dialogs.removeAllListeners("-run-dialog");
      dialogs.on("-run-dialog", ({ dialogType, messageText }, reply) => {
        // Without the second one, which is for a text of the user, Electron crashes.
        const answer = (isOk: boolean) => reply(isOk, "");
        const asked = { kind: dialogType === "confirm" ? "confirm" : "alert", text: messageText } as const;
        if (listener(asked) === false) return answer(false);
        void ask(asked, texts()).then(answer, () => answer(false));
      });
    },
    resize: (width) => place.resize(width),
    // Chrome draws nothing for a hidden page, and its own protocol would wait for that forever.
    picture: async () => (await webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG(),
    close: () => {
      shown.delete(id);
      place.close();
      if (!isOfSite) void own.clearData();
    },
  };
};

type Dialogs = {
  removeAllListeners(name: "-run-dialog"): void;
  on(name: "-run-dialog", listener: (dialog: { dialogType: string; messageText: string }, reply: (isOk: boolean, text: string) => void) => void): void;
};

/**
 * Has every page report by `Runtime.bindingCalled` that somebody writes a password on it, also in a frame
 * of another site. The page can't be asked afterwards, because it may have gone on by then.
 */
async function noticePasswords(protocol: Debugger): Promise<void> {
  const watch = async (session?: string) => {
    const send = (method: string, params = {}) => protocol.sendCommand(method, params, session);
    for (const domain of ["Page", "Runtime"]) await send(`${domain}.enable`);
    // The scripts of the page reach nothing in this world.
    await send("Runtime.addBinding", { name: "noticePassword", executionContextName: "app" });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: NOTICE_PASSWORDS, worldName: "app" });
    // The frames of other sites are apart from the page, and wait until this is over.
    const frames = { flatten: true, filter: [{ type: "iframe" }] };
    await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, ...frames });
    await send("Runtime.runIfWaitingForDebugger");
  };
  protocol.on("message", (_event, method, { sessionId }) => {
    // A frame can be gone before this is over.
    if (method === "Target.attachedToTarget") watch(sessionId).catch(() => {});
  });
  await watch();
}

/** A page that writes itself anew, with document.open(), loses its listeners. */
const NOTICE_PASSWORDS = `
  const look = (event) => {
    if (event.isTrusted && event.composedPath()[0].type === "password") noticePassword("");
  };
  const listen = () => {
    for (const type of ["keydown", "input"]) addEventListener(type, look, true);
  };
  listen();
  new MutationObserver(listen).observe(document, { childList: true });
`;
