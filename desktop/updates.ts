import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app, dialog, net, Notification } from "electron";
import type { Texts } from "../shared/locales/index.ts";

const CHECK_INTERVAL_MS = 4 * 60 * 60_000;

/** The command that README.md names for installing the app. The address comes from the environment. */
const INSTALL: Partial<Record<NodeJS.Platform, [program: string, ...args: string[]]>> = {
  win32: [
    "powershell.exe",
    "-NoProfile",
    "-Command",
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $url = $env:TSUKIBITO_BUILDS; irm "$url/install.ps1" | iex',
  ],
  darwin: [
    "/bin/sh",
    "-c",
    'script=$(curl -fsSL "$TSUKIBITO_BUILDS/install.sh") && sh -c "$script" install "$TSUKIBITO_BUILDS"',
  ],
};

/** Looks for newer builds in the place that this one came from. */
export class Updates {
  /** The version that can be installed */
  available: string | null = null;
  /** The address of the folder with the builds. An app that runs from its source has none */
  readonly #builds?: string;
  readonly #logPath: string;
  readonly #texts: () => Texts["desktop"];

  constructor(home: string, texts: () => Texts["desktop"]) {
    this.#logPath = join(home, "update.log");
    this.#texts = texts;
    const about = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
    this.#builds = process.env.TSUKIBITO_BUILDS ?? about.builds;
    if (!this.#builds) return;
    void this.#check();
    setInterval(() => void this.#check(), CHECK_INTERVAL_MS);
  }

  /** The script waits until the app has ended, replaces it, and starts it again. */
  install(): void {
    const [program, ...args] = INSTALL[process.platform]!;
    const log = openSync(this.#logPath, "w");
    const script = spawn(program, args, {
      env: { ...process.env, TSUKIBITO_BUILDS: this.#builds },
      detached: true,
      windowsHide: true,
      stdio: ["ignore", log, log],
    });
    closeSync(log);
    script.unref();
    script.on("error", ({ message }) => this.#fail(message));
    script.on("exit", (code) => {
      if (code !== 0) this.#fail(readFileSync(this.#logPath, "utf8"));
    });
  }

  #fail(reason: string): void {
    dialog.showErrorBox(this.#texts().updateFailed, reason);
  }

  async #check(): Promise<void> {
    // Without a connection, the next check may succeed. This knows the proxy of the computer.
    const answer = await net.fetch(`${this.#builds}/latest.json`, { cache: "no-store" }).catch(() => null);
    if (!answer?.ok) return;
    const { version } = (await answer.json()) as { version: string };
    // Any other version counts, so that a bad one can be taken back.
    if (version === app.getVersion() || version === this.available) return;
    this.available = version;
    const { updateReady, updateHint } = this.#texts();
    const notification = new Notification({ title: updateReady(version), body: updateHint });
    notification.on("click", () => this.install());
    notification.show();
  }
}
