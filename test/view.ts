import { randomUUID } from "node:crypto";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect } from "vitest";
import type { OpenView } from "../server/webPage.ts";

const SIZE = { width: 1280, height: 800 };

/** What the user has on each page, by its id */
const users = new Map<string, { page: Page; onTouched: (signsIn: boolean) => void }>();
/** The pages on which a press names a part, instead of doing something there */
const picking = new Set<string>();

/** Presses what has this name on a page, as the user does in the pane of the desktop app. */
export async function pressAsUser(id: string, name: string): Promise<void> {
  const { page, onTouched } = users.get(id)!;
  onTouched(false);
  await page.getByText(name, { exact: true }).click();
}

/** Presses what has this name, once that names a part of the page. */
export async function pointAsUser(id: string, name: string): Promise<void> {
  const { page, onTouched } = users.get(id)!;
  await expect.poll(() => picking.has(id)).toBe(true);
  const { x, y, width, height } = (await page.getByText(name, { exact: true }).boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  onTouched(false);
  await page.mouse.down();
  await page.mouse.up();
}

/** Writes a password into the field for it and sends it off, as the user does there. */
export async function signInAsUser(id: string): Promise<void> {
  const { page, onTouched } = users.get(id)!;
  onTouched(true);
  await page.locator("[type=password]").fill("only the user knows");
  await page.locator("[type=password]").press("Enter");
  await page.locator("[type=password]").waitFor({ state: "detached" });
}

let browser: Browser;
/** The pages of sites share their sign-ins, as in the desktop app. */
let sites: BrowserContext | undefined;
// Not in the first test, because Chrome can take 10 seconds for its first start on a computer.
beforeAll(async () => {
  browser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME_PATH });
});
afterEach(async () => {
  await sites?.close();
  sites = undefined;
});
afterAll(() => browser?.close(), 60_000);

/**
 * Opens a page in Google Chrome where the desktop app has a view of Electron (desktop/view.ts). Both are
 * operated by the same protocol. test/desktop.test.ts tries the other one.
 */
export const openView: OpenView = async (reach) => {
  const id = randomUUID();
  const isOfSite = "except" in reach;
  sites ??= isOfSite ? await browser.newContext({ viewport: SIZE }) : undefined;
  const page = isOfSite ? await sites!.newPage() : await browser.newPage({ viewport: SIZE });
  const protocol = await page.context().newCDPSession(page);
  return {
    id,
    isShown: false,
    // The desktop app hears of every press. Here a test says that the user has pressed something.
    onTouched: (listener) => void users.set(id, { page, onTouched: listener }),
    onNewTab: (listener) =>
      void page.on("popup", async (other) => {
        // The desktop app hears of the address before there is a page.
        await other.waitForURL(/^http/, { waitUntil: "commit" });
        const url = other.url();
        await other.close();
        listener(url);
      }),
    onTitle: (listener) => void page.on("load", listener),
    onDialog: (listener) =>
      void page.on("dialog", (dialog) => {
        const kind = dialog.type() === "confirm" ? "confirm" : "alert";
        if (listener({ kind, text: dialog.message() }) === false) void dialog.dismiss();
      }),
    resize: (width) => page.setViewportSize({ ...SIZE, width: width ?? SIZE.width }),
    send: async (method, params) => {
      const answer = await protocol.send(method as never, params as never);
      if (method !== "Overlay.setInspectMode") return answer;
      if ((params as { mode: string }).mode === "none") picking.delete(id);
      else picking.add(id);
      return answer;
    },
    on: (listener) => void protocol.on("event", ({ method, params }) => listener(method, params)),
    picture: () => page.screenshot(),
    close: () => {
      users.delete(id);
      void (isOfSite ? page : page.context()).close().catch(() => {});
    },
  };
};
