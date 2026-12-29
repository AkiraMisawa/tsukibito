// The browser in which experts try the web apps that they change, and which the user can watch
import { randomUUID } from "node:crypto";
import { BrowserWindow, type Point, type Rectangle, session, WebContentsView } from "electron";
import type { View } from "../server/webPage.ts";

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

/**
 * Opens a page. It runs code of a model outside of the sandbox, so it reaches only the server at this
 * address, gets nothing else of this computer, and forgets everything when it is closed.
 */
export async function openView(address: string): Promise<View> {
  const id = randomUUID();
  const own = session.fromPartition(`web-app-${id}`);
  // Chrome keeps to this: what goes elsewhere fails, whether it is a picture, a link or a script.
  own.webRequest.onHeadersReceived(({ responseHeaders }, answer) =>
    answer({ responseHeaders: { ...responseHeaders, "connection-allowlist": ["(response-origin)"] } }),
  );
  own.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  own.on("will-download", (event) => event.preventDefault());

  const webPreferences = { session: own, sandbox: true, disableDialogs: true, backgroundThrottling: false };
  const view = new WebContentsView({ webPreferences });
  const { webContents } = view;
  // There is only one page, so what would open another one leads there.
  webContents.setWindowOpenHandler(({ url }) => {
    if (URL.parse(url)?.origin === address) void webContents.loadURL(url).catch(() => {});
    return { action: "deny" };
  });
  webContents.on("will-prevent-unload", (event) => event.preventDefault());
  await webContents.loadURL("about:blank");
  webContents.debugger.attach();
  // Otherwise Electron soon draws a page that nobody sees only once in a while, and each step waits for that.
  webContents.beginFrameSubscription(true, () => {});

  const place = new Shown(view);
  shown.set(id, place);
  /** Whether what is pressed next comes from the expert. Electron reports it like what the user presses */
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
    on: (listener) => void webContents.debugger.on("message", (_event, method, params) => listener(method, params)),
    onTouched: (listener) =>
      void webContents.on("input-event", (_event, { type }) => {
        if (!PRESSES.has(type)) return;
        if (!isExpected) listener();
        isExpected = false;
      }),
    resize: (width) => place.resize(width),
    // Chrome draws nothing for a hidden page, and its own protocol would wait for that forever.
    picture: async () => (await webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG(),
    close: () => {
      shown.delete(id);
      place.close();
      void own.clearData();
    },
  };
}
