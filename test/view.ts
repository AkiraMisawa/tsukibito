import { randomUUID } from "node:crypto";
import { type Browser, chromium, type Page } from "playwright-core";
import { afterAll, beforeAll } from "vitest";
import type { OpenView } from "../server/webPage.ts";

const SIZE = { width: 1280, height: 800 };

/** What the user has on each page, by its id */
const users = new Map<string, { page: Page; onTouched: () => void }>();

/** Presses what has this name on a page, as the user does in the pane of the desktop app. */
export async function pressAsUser(id: string, name: string): Promise<void> {
  const { page, onTouched } = users.get(id)!;
  onTouched();
  await page.getByText(name, { exact: true }).click();
}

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
  const id = randomUUID();
  const page = await browser.newPage({ viewport: SIZE });
  const protocol = await page.context().newCDPSession(page);
  return {
    id,
    isShown: false,
    // The desktop app hears of every press. Here a test says that the user has pressed something.
    onTouched: (listener) => void users.set(id, { page, onTouched: listener }),
    resize: (width) => page.setViewportSize({ ...SIZE, width: width ?? SIZE.width }),
    send: (method, params) => protocol.send(method as never, params as never) as never,
    on: (listener) => void protocol.on("event", ({ method, params }) => listener(method, params)),
    picture: () => page.screenshot(),
    close: () => {
      users.delete(id);
      void page.context().close().catch(() => {});
    },
  };
};
