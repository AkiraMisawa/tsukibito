import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll } from "vitest";
import type { OpenView } from "../server/webPage.ts";

let browser: Browser;
// Not in the first test, because Chrome can take 10 seconds for its first start on a computer.
beforeAll(async () => {
  browser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME_PATH });
});
afterAll(() => browser?.close(), 60_000);

/**
 * Opens a page in Google Chrome where the desktop app has a view of Electron (desktop/view.ts). Both are
 * operated by the same protocol. test/desktop.test.ts tries the other one.
 */
export const openView: OpenView = async () => {
  const page = await browser.newPage();
  const protocol = await page.context().newCDPSession(page);
  return {
    send: (method, params) => protocol.send(method as never, params as never) as never,
    on: (listener) => void protocol.on("event", ({ method, params }) => listener(method, params)),
    picture: () => page.screenshot(),
    close: () => void page.context().close().catch(() => {}),
  };
};
