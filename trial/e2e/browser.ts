import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { type Context, type Locator, launch, type PreparedEngine, prepare } from "@e2e-dev/core";
import { type WebEngine, type WebScreen, web } from "@e2e-dev/web/engine";
import { serve } from "@hono/node-server";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { condition } from "../../test/conditions.ts";
import { app } from "../../test/harness.ts";
import { PATIENCE_MS } from "../../test/patience.ts";
import { begin, end, timed } from "../timing.ts";

// What test/browser.ts does, with e2e instead of Playwright. Only what the ported tests need.

export let context: Context<WebEngine>;
export let page: WebScreen;
let browser: PreparedEngine<WebEngine>;
let server: Server;

beforeAll(async () => {
  // e2e wants to know the address before it starts the browser, so all tests of a file share it.
  const fetch = async (request: Request) => {
    if (condition.delayMs && !request.url.endsWith(".woff2")) await sleep(condition.delayMs);
    return app.fetch(request);
  };
  server = serve({ fetch, hostname: "127.0.0.1", port: 0 }) as Server;
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = prepare(
    web({ app: { url, permissions: { "clipboard-read": "grant", "clipboard-write": "grant" } } }),
    { timeout: PATIENCE_MS },
  );
  // It starts with the first context.
  await timed("launch", "", async () => (await launch(browser)).dispose());
});
afterAll(async () => {
  await timed("quit", "", async () => browser?.dispose());
  server?.close();
});

beforeEach(async ({ task }) => {
  context = await timed("page", task.name, () =>
    launch(browser, { overrides: process.env.TZ ? { timezoneId: process.env.TZ } : {} }),
  );
  page = context.screen;
  await context.onDialog("accept");
  begin();
});
afterEach(async ({ task }) => {
  end(task.name, !task.result?.errors?.length);
  if (task.result?.errors?.length) {
    console.error(`The screen shows:\n${await page.evaluate(() => document.body.innerText).catch(String)}`);
  }
  const errors = await context.app.errors.snapshot().catch((error) => [error]);
  await timed("close", task.name, () => context.dispose());
  expect(errors).toEqual([]);
});

export const open = () => page.navigate("/");

/** A part of a text, in any case, as Playwright takes every name */
const part = { exact: false } as const;
export const message = () => page.getByRole("textbox", "Message");
export const posts = () => page.locator("main .line:has(> .topic-link):has(.message.assistant)");
export const reply = () => page.locator(".message.assistant");
export const card = () => page.getByRole("region", "Question", part);
export const person = (name: string) =>
  page.getByRole("navigation", "tsukibito and the experts", part).getByRole("link", name, part);
export const tab = (name: string) => page.getByRole("navigation", "Views", part).getByRole("link", name);
export const cells = () => page.getByRole("main").getByRole("gridcell").allTextContents();

export async function talkTo(name: string): Promise<void> {
  if (name === "tsukibito") {
    await person(name).click();
    const newTopic = page.getByRole("link", "New topic", part);
    await newTopic.or(page.locator("main:has(p.when) .name").filter({ hasText: name })).waitFor();
    if (!(await newTopic.isVisible())) return;
    await newTopic.click();
    return page.getByText("tsukibito no longer reads what is above", part).waitFor();
  }
  // e2e has no `and` yet, so this is a selector as a whole.
  await page
    .locator('nav[aria-label="tsukibito and the experts"] :is([href="#"], [href^="#expert/"])')
    .filter({ hasText: name })
    .click();
  await page.locator("main:has(p.when) .name").filter({ hasText: name }).waitFor();
}

export async function send(text: string): Promise<void> {
  await message().fill(text);
  await page.getByRole("button", "Send").click();
}

/** Notes every name that stands above the conversation from now on. */
export async function watchHeading(): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const names = new Set<string>();
    Object.assign(window, { names });
    const note = () => names.add(document.querySelector("h1")!.textContent);
    note();
    const watched = { subtree: true, childList: true, characterData: true };
    new MutationObserver(note).observe(document.body, watched);
    return null;
  });
  return () => page.evaluate(() => [...(window as unknown as { names: Set<string> }).names]);
}

/** What a selector finds inside of something. In e2e, only the screen takes selectors. */
export const inside = (within: Locator, selector: string) => page.locator(selector, { within });
