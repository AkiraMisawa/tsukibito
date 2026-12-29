// The browser in which experts try the web apps that they change
import { randomUUID } from "node:crypto";
import { BrowserWindow, session, WebContentsView } from "electron";
import type { View } from "../server/webPage.ts";

const SIZE = { x: 0, y: 0, width: 1280, height: 800 };

/**
 * Opens a page that nobody sees. It runs code of a model outside of the sandbox, so it reaches only the
 * server at this address, gets nothing else of this computer, and forgets everything when it is closed.
 */
export async function openView(address: string): Promise<View> {
  const own = session.fromPartition(`web-app-${randomUUID()}`);
  // Chrome keeps to this: what goes elsewhere fails, whether it is a picture, a link or a script.
  own.webRequest.onHeadersReceived(({ responseHeaders }, answer) =>
    answer({ responseHeaders: { ...responseHeaders, "connection-allowlist": ["(response-origin)"] } }),
  );
  own.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
  own.setPermissionCheckHandler(() => false);
  own.on("will-download", (event) => event.preventDefault());

  const window = new BrowserWindow({ show: false, ...SIZE });
  const webPreferences = { session: own, sandbox: true, disableDialogs: true, backgroundThrottling: false };
  const view = new WebContentsView({ webPreferences });
  window.contentView.addChildView(view);
  view.setBounds(SIZE);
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
  return {
    send: (method, params) => webContents.debugger.sendCommand(method, params),
    on: (listener) => void webContents.debugger.on("message", (_event, method, params) => listener(method, params)),
    // Chrome draws nothing for a hidden page, and its own protocol would wait for that forever.
    picture: async () => (await webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG(),
    close: () => {
      webContents.close();
      window.destroy();
      void own.clearData();
    },
  };
}
