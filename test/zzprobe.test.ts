import { appendFileSync } from "node:fs";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { type AddressInfo, createServer as createSocket } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { promisify } from "node:util";
import electronPath, { type WebContentsView } from "electron";
import type { ElectronApplication, Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect, inject, onTestFinished, test, vi } from "vitest";
import { useShellPath } from "../desktop/environment.ts";
import { removeFolder } from "../server/files.ts";
import { SPEECH_MODEL } from "../server/speechModel.ts";
import { copySource, iconMenu, launch, sourceArgs } from "./electron.ts";
import { dragFiles } from "./dragging.ts";
import type { Call } from "./fake-azure.ts";
import { addGivenFolder, write } from "./folders.ts";
import { azure, freePort, home, restartWith } from "./harness.ts";
import { PATIENCE_MS } from "./patience.ts";
import { QUICK_BACKEND, recording, voice } from "./speech.ts";
import { startForge } from "./web-app/start.ts";
import { startSite } from "./web-site.ts";

const WINDOWS = process.platform === "win32";

const source = mkdtempSync(join(tmpdir(), "tsukibito-desktop-"));
beforeAll(() => copySource(source, inject("webRoot")));
afterAll(() => removeFolder(source));

const opened: ElectronApplication[] = [];
// Runs before the harness deletes the data.
afterEach(async () => {
  for (const electron of opened.splice(0)) await electron.close().catch(() => {});
});

/** Starts the desktop app with data of its own, next to the app of the harness. */
async function openDesktop(settings: object = {}, options: Parameters<typeof launch>[1] = {}) {
  const port = await freePort();
  const models = [{ id: "gpt-5" }];
  write("desktop/config.json", JSON.stringify({ port, language: "en", azure: { baseUrl: azure.url, models }, ...settings }));
  const electron = await launch(join(home, "desktop"), options);
  opened.push(electron);
  const ended = once(electron.process(), "exit").then(([code]) => code as number);
  const window = await electron.firstWindow();
  await window.getByRole("textbox", { name: "Message" }).waitFor({ state: "attached" });
  return { electron, window, port, ended };
}

const isVisible = (electron: ElectronApplication) =>
  electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible());
const closeWindow = (electron: ElectronApplication) =>
  electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());

/** Runs the desktop app until it ends by itself, and returns what it wrote. */
async function runDesktop(folder: string, probe?: string) {
  const env = { ...process.env, TSUKIBITO_HOME: join(home, folder) };
  const child = spawn(electronPath as unknown as string, sourceArgs(probe), { env });
  const [output, [code]] = await Promise.all([child.stdout.toArray(), once(child, "exit")]);
  return { code, output: Buffer.concat(output).toString() };
}



for (const waits of [false, true]) {
  test(`probe ${waits}`, { tags: ["PROJ-46"] }, async () => {
    write("desktop/projects/stock/PROJECT.md", "---\nname: Move the stock\n---\n");
    const { window, electron } = await openDesktop();
    const state = () =>
      window.evaluate(() => ({
        paints: performance.getEntriesByType("paint").map(({ startTime }) => Math.round(startTime)),
        size: [innerWidth, innerHeight, screen.width, screen.height],
        seen: document.visibilityState,
        focus: document.hasFocus(),
        hash: location.hash,
        now: Math.round(performance.now()),
        stored: localStorage.getItem("pane"),
        top: Math.round([...document.querySelectorAll("a")].find((a) => a.textContent!.startsWith("Move the stock"))?.getBoundingClientRect().top ?? -1),
        got: (globalThis as any).got,
      }));
    await window.evaluate(() => {
      const got: string[] = ((globalThis as any).got = []);
      const note = (text: string) => got.push(`${Math.round(performance.now())} ${text}`);
      for (const type of ["mousemove", "mousedown", "mouseup", "click"]) {
        addEventListener(type, (e) => note(`${type} ${(e.target as Element).closest?.("a")?.textContent ?? (e.target as Element).className}`), true);
      }
      for (const type of ["resize", "focus", "blur", "hashchange"]) addEventListener(type, () => note(`${type} ${innerWidth}`));
      document.addEventListener("visibilitychange", () => note(document.visibilityState));
    });
    const shownBefore = await isVisible(electron);
    if (waits) await expect.poll(async () => (await state()).paints.length).toBeGreaterThan(0);
    const before = await state();
    await window.getByRole("link", { name: "Move the stock" }).click();
    await new Promise((r) => setTimeout(r, 2500));
    const pane = await window.getByRole("complementary", { name: "Threads, tasks and files" }).count();
    const after = await state();
    if (!pane) await window.getByRole("link", { name: "Move the stock" }).click();
    await new Promise((r) => setTimeout(r, 500));
    const again = await window.getByRole("complementary", { name: "Threads, tasks and files" }).count();
    appendFileSync("/tmp/probe.out", `${pane ? "fine" : "LOST"} ${waits} ${JSON.stringify({ shownBefore, before, after, again })}\n`);
  });
}
