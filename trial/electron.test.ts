import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "@e2e-dev/core";
import { electron } from "@e2e-dev/electron/engine";
import { expect, inject, test } from "vitest";
import { removeFolder } from "../server/files.ts";
import { copySource } from "../test/electron.ts";
import { write } from "../test/folders.ts";
import { azure, freePort, home } from "../test/harness.ts";

// The desktop app with e2e: a part of "goes on without its window" in test/desktop.test.ts.
const LINUX = process.platform === "linux";

test("goes on without its window", { tags: ["APP-2"] }, async () => {
  const source = mkdtempSync(join(tmpdir(), "tsukibito-desktop-"));
  copySource(source, inject("webRoot"));
  const port = await freePort();
  const models = [{ id: "gpt-5" }];
  write("desktop/config.json", JSON.stringify({ port, language: "en", azure: { baseUrl: azure.url, models } }));
  // On Linux, start this with xvfb-run. e2e puts the arguments behind the app, where Electron knows no "-r".
  const launchArguments = LINUX
    ? ["--disable-gpu"]
    : [];
  const env = { TSUKIBITO_HOME: join(home, "desktop"), AZURE_OPENAI_API_KEY: "test-key" };
  const begun = performance.now();
  const context = await launch(electron({ app: { appPath: source, launchArguments }, env }), { timeout: 20_000 });
  try {
    await context.app.open();
    const { app, screen } = context;
    await screen.getByRole("textbox", "Message").waitFor({ state: "attached" });
    console.log(`ready after ${Math.round(performance.now() - begun)} ms`);
    const isVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible());
    await expect.poll(isVisible).toBe(true);
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.close();
      return null;
    });
    expect(await isVisible()).toBe(false);
    expect((await fetch(`http://127.0.0.1:${port}`)).ok).toBe(true);
    await screen.evaluate(async () => {
      await (globalThis.window as unknown as { desktop: { show(): Promise<void> } }).desktop.show();
      return null;
    });
    await expect.poll(isVisible).toBe(true);
  } finally {
    await context.dispose();
    await removeFolder(source);
  }
});
