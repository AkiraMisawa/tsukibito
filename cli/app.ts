import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loadConfig, type Config } from "../server/config.ts";
import { en } from "../shared/locales/en.ts";
import { explain, type Problem } from "../shared/problems.ts";

const CHECK_MS = 100;
/** Another program on the same port may accept the question and never answer it. */
const ANSWER_TIMEOUT_MS = 5000;
const START_TIMEOUT_MS = 60_000;

/** The copy of the repository that this is part of */
export const root = join(import.meta.dirname, "..");

/** The app as a program in the background, which needs no terminal */
export class App {
  readonly home: string;
  readonly logPath: string;

  constructor(home: string) {
    this.home = home;
    this.logPath = join(home, "app.log");
  }

  /** Read anew each time, because the user can change the settings at any time */
  get config(): Config {
    return loadConfig(this.home);
  }

  get address(): string {
    return `http://localhost:${this.config.port}`;
  }

  isRunning(): Promise<boolean> {
    const signal = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
    return fetch(`${this.address}/api/settings`, { signal }).then(
      ({ ok }) => ok,
      () => false,
    );
  }

  /** Does nothing when the app is running already. Throws with the reason when it can't start. */
  async start(): Promise<void> {
    if (await this.isRunning()) return;
    mkdirSync(this.home, { recursive: true });
    const envFiles = [root, this.home].map((folder) => `--env-file-if-exists=${join(folder, ".env")}`);
    const log = openSync(this.logPath, "w");
    const server = spawn(process.execPath, [...envFiles, join(root, "server", "main.ts")], {
      cwd: this.home,
      env: { ...process.env, TSUKIBITO_HOME: this.home },
      detached: true,
      windowsHide: true,
      stdio: ["ignore", log, log],
    });
    closeSync(log);
    let ended = false;
    server.once("exit", () => (ended = true));

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (!(await this.isRunning())) {
      if (ended) throw new Error(readFileSync(this.logPath, "utf8").trim());
      if (Date.now() > deadline) throw new Error(`tsukibito does not answer. See ${this.logPath}`);
      await sleep(CHECK_MS);
    }
    server.unref();
  }

  /** Returns whether the app was running. Throws while a reply is in progress. */
  async stop(): Promise<boolean> {
    if (!(await this.isRunning())) return false;
    // The app may be gone before its answer arrives.
    const response = await fetch(`${this.address}/api/stop`, { method: "POST" }).catch(() => null);
    if (response && !response.ok) {
      const { error } = (await response.json()) as { error: Problem };
      throw new Error(explain(en, error));
    }
    while (await this.isRunning()) await sleep(CHECK_MS);
    return true;
  }

  /** Keeps a reason that nobody can see, because there is no terminal. */
  writeLog(text: string): void {
    writeFileSync(this.logPath, `${text}\n`);
  }
}
