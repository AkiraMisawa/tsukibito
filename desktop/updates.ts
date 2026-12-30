import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { app, dialog, net, Notification } from "electron";
import { readIfExists } from "../server/files.ts";
import type { Texts } from "../shared/locales/index.ts";

const CHECK_INTERVAL_MS = 4 * 60 * 60_000;
/**
 * How long it waits when a check has failed, and twice as long every further time. The app often
 * starts together with the computer, before there is a network.
 */
const FIRST_RETRY_MS = 60_000;
const TIMEOUT_MS = 30_000;

/**
 * Does the same as the command that README.md names for installing the app. If that fails, the reason is
 * in the log.
 */
const INSTALL =
  process.platform === "win32"
    ? [
        // PowerShell does nothing when it is detached. When this app ends, Windows ends only cmd.exe.
        "cmd.exe",
        "/d",
        "/c",
        "powershell.exe",
        "-NoProfile",
        "-Command",
        "$url = $env:TSUKIBITO_BUILDS; try { irm ($url + '/install.ps1') | iex } " +
          "catch { [IO.File]::WriteAllText($env:TSUKIBITO_LOG, $_); exit 1 }",
      ]
    : [
        "/bin/sh",
        "-c",
        // Many Linux computers have only one of the two programs for downloads.
        `exec 2> "$TSUKIBITO_LOG"
         if command -v curl > /dev/null; then get="curl -fsSL"; else get="wget -nv -O-"; fi
         script=$($get "$TSUKIBITO_BUILDS/install.sh") && sh -c "$script" install "$TSUKIBITO_BUILDS"`,
      ];

/** Looks for newer builds in the place that this one came from. */
export class Updates {
  /** The version that can be installed */
  available: string | null = null;
  /** Downloading takes a while, so the menu says that it goes on */
  installing = false;
  /** The address of the folder with the builds. An app that runs from its source has none */
  readonly #builds?: string;
  readonly #logPath: string;
  readonly #texts: () => Texts["desktop"];
  readonly #onChange: () => void;

  constructor(home: string, texts: () => Texts["desktop"], onChange: () => void) {
    this.#logPath = join(home, "update.log");
    this.#texts = texts;
    this.#onChange = onChange;
    const about = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
    this.#builds = process.env.TSUKIBITO_BUILDS ?? about.builds;
    if (!this.#builds) return;
    void this.#keepChecking();
  }

  /** The script waits until the app has ended, replaces it, and starts it again. */
  install(): void {
    if (this.installing) return;
    this.installing = true;
    this.#onChange();
    rmSync(this.#logPath, { force: true });
    const [program, ...args] = INSTALL;
    const script = spawn(program!, args, {
      env: { ...process.env, TSUKIBITO_BUILDS: this.#builds, TSUKIBITO_LOG: this.#logPath },
      // It has to go on when the app has ended.
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: "ignore",
    });
    script.unref();
    script.on("error", ({ message }) => this.#fail(message));
    script.on("exit", (code) => {
      if (code !== 0) this.#fail(readIfExists(this.#logPath) ?? `${program}: ${code}`);
    });
  }

  #fail(reason: string): void {
    this.installing = false;
    this.#onChange();
    dialog.showErrorBox(this.#texts().updateFailed, reason);
  }

  async #keepChecking(): Promise<void> {
    let retryMs = FIRST_RETRY_MS;
    for (;;) {
      let wait = CHECK_INTERVAL_MS;
      try {
        await this.#check();
        retryMs = FIRST_RETRY_MS;
      } catch (error) {
        console.error("Could not look for another build", error);
        wait = retryMs;
        retryMs = Math.min(retryMs * 2, CHECK_INTERVAL_MS);
      }
      await sleep(wait);
    }
  }

  async #check(): Promise<void> {
    // This knows the proxy of the computer.
    const answer = await net.fetch(`${this.#builds}/latest.json`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!answer.ok) throw new Error(`${answer.status}`);
    const { version } = (await answer.json()) as { version: string };
    // Any other version counts, so that a bad one can be taken back.
    if (version === app.getVersion() || version === this.available) return;
    this.available = version;
    this.#onChange();
    const { updateReady, updateHint } = this.#texts();
    const notification = new Notification({ title: updateReady(version), body: updateHint });
    notification.on("click", () => this.install());
    notification.show();
  }
}
