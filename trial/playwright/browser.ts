import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { serve } from "@hono/node-server";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { ahead, condition, shiftClock } from "../../test/conditions.ts";
import { app } from "../../test/harness.ts";
import { PATIENCE_MS } from "../../test/patience.ts";
import { begin, end, timed } from "../timing.ts";

// test/browser.ts with times instead of coverage.
// Drives the real screen in Google Chrome. CHROME_PATH points to another Chromium if there is none.
// Importing this file opens a new page for every test.

export let page: Page;
let browser: Browser;
/** What a WAV file there says is what the microphone hears, over and over. */
export const microphone = join(tmpdir(), `microphone-${randomUUID()}.wav`);
let server: Server | undefined;
/** What went wrong in the page without anybody handling it */
let errors: string[];

beforeAll(async () => {
  browser = await timed("launch", "", () =>
    chromium.launch({
      channel: "chrome",
      executablePath: process.env.CHROME_PATH,
      args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${microphone}`],
    }),
  );
});
// Playwright ends a Chrome that hangs, but only after 30 seconds.
afterAll(async () => {
  await timed("quit", "", async () => browser?.close());
  rmSync(microphone, { force: true });
}, 60_000);

/**
 * Playwright looks after 20, 50, 100 and 100 ms and then only every 500 ms, unless it has less than 2.5 s in all.
 * So this waits several times for a short time, which makes it look every 100 ms.
 */
function lookMoreOften(): void {
  const locator = Object.getPrototypeOf(page.locator("body")) as Locator & { quick?: boolean };
  if (locator.quick) return;
  const { waitFor } = locator;
  locator.quick = true;
  locator.waitFor = async function (this: Locator, { timeout = PATIENCE_MS, ...options } = {}) {
    const until = performance.now() + timeout;
    while (true) {
      const left = until - performance.now();
      try {
        return await waitFor.call(this, { ...options, timeout: Math.min(Math.max(left, 1), 2_400) });
      } catch (error) {
        if ((error as Error).name !== "TimeoutError" || left <= 2_400) throw error;
      }
    }
  };
}

beforeEach(async ({ task }) => {
  // Chrome on Windows leaves TZ out of account, but the app doesn't.
  page = await timed("page", task.name, () => browser.newPage({ timezoneId: process.env.TZ }));
  page.setDefaultTimeout(PATIENCE_MS);
  if (process.env.QUICK) lookMoreOften();
  errors = [];
  // The screen itself reports the mistakes of a page that runs in it.
  const inPage = /\/api\/projects\/[^/]+\/page\?/;
  page.on("pageerror", ({ stack, message }) => inPage.test(stack ?? "") || errors.push(stack ?? message));
  page.on("dialog", (dialog) => dialog.accept());
  if (ahead !== 0) await page.addInitScript(`(${shiftClock})(() => ${ahead})`);
  begin();
});
afterEach(async ({ task }) => {
  end(task.name, !task.result?.errors?.length);
  if (task.result?.errors?.length) console.error(`The screen shows:\n${await page.locator("body").innerText()}`);
  await timed("close", task.name, () => page.close());
  server?.close();
  expect(errors).toEqual([]);
});

/** Opens the screen on the server that the harness has started. */
export async function open(): Promise<void> {
  const opened = page;
  // The harness may restart the app, so look it up for every request.
  const fetch = async (request: Request) => {
    // Grids wait for dozens of font files, which are on the same computer in use.
    if (condition.delayMs && !request.url.endsWith(".woff2")) await sleep(condition.delayMs);
    return opened.isClosed() ? new Response(null, { status: 503 }) : app.fetch(request);
  };
  server = serve({ fetch, hostname: "127.0.0.1", port: 0 }) as Server;
  await once(server, "listening");
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
}

/** Exactly, because the settings have a field for the time of a message. */
export const message = () => page.getByRole("textbox", { name: "Message", exact: true });
/** The answers of experts in a conversation with tsukibito, each below the thread that it comes from */
export const posts = () => page.locator("main .line:has(> .topic-link):has(.message.assistant)");
export const reply = () => page.locator(".message.assistant");
/** How many pixels of the conversation are below what the screen shows */
export const belowView = () =>
  page.getByRole("main").evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight);
export const card = () => page.getByRole("region", { name: "Question" });
/** tsukibito or an expert in the list on the left */
export const person = (name: string) =>
  page.getByRole("navigation", { name: "tsukibito and the experts" }).getByRole("link", { name });
/** One of the views on whoever has been chosen there */
export const tab = (name: string) =>
  page.getByRole("navigation", { name: "Views" }).getByRole("link", { name, exact: true });
export const cells = () => page.getByRole("main").getByRole("gridcell").allTextContents();

/** Allows notifications once the page asks, and keeps them. Call this before opening the page. */
export async function watchNotifications() {
  await page.addInitScript(() => {
    const shown: Notification[] = [];
    class FakeNotification {
      static get permission() {
        return sessionStorage.getItem("permission") ?? "default";
      }
      static async requestPermission() {
        sessionStorage.setItem("permission", "granted");
        return "granted";
      }
      text: string;
      constructor(title: string, { body }: { body: string }) {
        this.text = `${title}: ${body}`;
        shown.push(this as unknown as Notification);
      }
      close() {}
    }
    Object.assign(window, { Notification: FakeNotification, shown });
  });
  type Watched = { shown: (Notification & { text: string })[] };
  return {
    told: () => page.evaluate(() => (window as unknown as Watched).shown.map(({ text }) => text)),
    clickLast: () =>
      page.evaluate(() => (window as unknown as Watched).shown.at(-1)!.onclick!(null!)),
  };
}

/** Notes every name that stands above the conversation from now on. */
export async function watchHeading(): Promise<() => Promise<string[]>> {
  const names = await page.evaluateHandle(() => {
    const names = new Set<string>();
    const note = () => names.add(document.querySelector("h1")!.textContent);
    note();
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    return names;
  });
  return () => names.evaluate((names) => [...names]);
}

/**
 * Opens a new conversation with an expert, or another topic with tsukibito if there was one before.
 * What is typed before it is there would be lost. The link leads to an open request until the list
 * knows that it has ended, so wait for that.
 */
export async function talkTo(name: string): Promise<void> {
  if (name === "tsukibito") {
    await person(name).click();
    const newTopic = page.getByRole("link", { name: "New topic" });
    // The page before can say what day it is too, but only this one has the name with it.
    await newTopic.or(page.locator("main:has(p.when) .name", { hasText: name })).waitFor();
    if (!(await newTopic.isVisible())) return;
    await newTopic.click();
    return page.getByText("tsukibito no longer reads what is above").waitFor();
  }
  const toNewChat = page.locator('[href="#"], [href^="#expert/"]');
  await person(name).and(toNewChat).click();
  // The page before can have the name too, but only this one says what day it is.
  await page.locator("main:has(p.when) .name", { hasText: name }).waitFor();
}

/** Enter does nothing until the models have loaded, so wait for that before pressing it. */
export const readyToSend = () =>
  page.getByRole("button", { name: "Send", exact: true, disabled: false }).waitFor();

export async function send(text: string): Promise<void> {
  await message().fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

/** Clicks in a grid. Its layers lie above each other, so this doesn't wait for the part to be on top. */
export async function clickPart(part: Locator, options: Parameters<Locator["click"]>[0] = {}): Promise<void> {
  await part.waitFor();
  await part.click({ ...options, force: true });
}

/** What another app gets when the user pastes. Windows changes the ends of lines in the clipboard. */
export async function paste(): Promise<{ html: string; text: string }> {
  // Returns once the page listens, so that the key can't come before that.
  const pasted = await page.evaluateHandle(() => {
    const { promise, resolve } = Promise.withResolvers<{ html: string; text: string }>();
    const read = (event: ClipboardEvent) => {
      event.stopImmediatePropagation();
      event.preventDefault();
      const get = (type: string) => event.clipboardData!.getData(type).replaceAll("\r\n", "\n");
      resolve({ html: get("text/html"), text: get("text/plain") });
    };
    window.addEventListener("paste", read, { capture: true, once: true });
    return { promise };
  });
  await page.keyboard.press("ControlOrMeta+v");
  return pasted.evaluate(({ promise }) => promise);
}
