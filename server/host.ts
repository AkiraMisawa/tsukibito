import { unwatchFile, watchFile } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { Config, ConfigFile } from "../shared/config.ts";
import { locales, pickLanguage } from "../shared/locales/index.ts";
import type { Problem } from "../shared/problems.ts";
import { Agent } from "./agent.ts";
import {
  changeSetting,
  configPath,
  parseConfig,
  prepareConfigFile,
  readConfigText,
  readValues,
} from "./configFile.ts";
import { toProblem, UserError } from "./errors.ts";
import { writeText } from "./files.ts";

const IDLE_CHECK_MS = 1000;
/** How often the settings file is looked at */
const FILE_CHECK_MS = 1000;

/** Runs an agent and replaces it when the settings or the accounts change. */
export class Host {
  readonly home: string;
  /** The settings file as it was last without a mistake */
  #text: string;
  #config: Config;
  #problem: Problem | null = null;
  #agent: Promise<Agent>;
  /** The settings that the agent runs with */
  #agentConfig: Config;
  #changes: Promise<unknown> = Promise.resolve();
  #replacing: Promise<void> | null = null;
  #stopped = false;

  private constructor(home: string) {
    this.home = home;
    this.#text = readConfigText(home);
    this.#config = parseConfig(this.#text);
    this.#agentConfig = this.#config;
    this.#agent = this.#start();
  }

  static async start(home: string): Promise<Host> {
    const host = new Host(home);
    await host.#agent;
    host.#explainFile();
    // Looks at the time of the file, because editors replace it in different ways.
    watchFile(configPath(home), { interval: FILE_CHECK_MS, persistent: false }, host.refresh);
    return host;
  }

  get config(): Config {
    return this.#config;
  }

  /** What the settings file says, without the defaults */
  get values(): ConfigFile {
    return readValues(this.#text);
  }

  /** The mistake in the settings file */
  get problem(): Problem | null {
    return this.#problem;
  }

  /** Whether the agent still runs with earlier settings */
  get waiting(): boolean {
    return needsNewAgent(this.#agentConfig, this.#config);
  }

  /** Waits for the new agent while it is being replaced. */
  get agent(): Promise<Agent> {
    return this.#agent;
  }

  /** Reads from the agent. Replacing it cuts off what it is reading, so the new one is asked again. */
  async read<T>(from: (agent: Agent) => Promise<T>): Promise<T> {
    const asked = this.#agent;
    const [result] = await Promise.allSettled([asked.then(from)]);
    if (this.#agent !== asked) return this.read(from);
    if (result.status === "rejected") throw result.reason;
    return result.value;
  }

  /** Uses what the settings file says now. With a mistake in it, the last settings stay in use. */
  refresh = (): void => {
    const report = (error: unknown) => {
      this.#problem = toProblem(error);
    };
    try {
      this.#readFile();
    } catch (error) {
      return report(error);
    }
    this.#inTurn(() => this.#updateAgent()).catch(report);
  };

  /** Changes one setting in the file, or removes it if there is no value. */
  changeSetting(path: string[], value: unknown): Promise<void> {
    return this.#inTurn(() => this.#save(changeSetting(readConfigText(this.home), path, value)));
  }

  /** Replaces the text of the file, unless it isn't `base` any more. */
  changeFile(text: string, base: string): Promise<void> {
    return this.#inTurn(async () => {
      if (readConfigText(this.home) !== base) throw new UserError("config-changed", undefined, 409);
      await this.#save(text);
    });
  }

  async useAccount(id: string): Promise<void> {
    await this.#changeAccounts((agent) => agent.accounts.use(id));
  }

  async signOut(id: string): Promise<void> {
    await this.#changeAccounts((agent) => agent.accounts.signOut(id));
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    unwatchFile(configPath(this.home), this.refresh);
    await this.#changes;
    await (await this.#agent).stop();
  }

  #start(): Promise<Agent> {
    return Agent.start(this.#config, this.home, () => void this.#replaceWhenIdle());
  }

  #changeAccounts(change: (agent: Agent) => Promise<void>): Promise<void> {
    return this.#inTurn(async () => {
      const agent = await this.#agent;
      if (agent.busy) throw new UserError("busy", undefined, 409);
      await change(agent);
      await this.#replaceAgent();
    });
  }

  /** Refuses a text with a mistake and leaves the file as it was. */
  async #save(text: string): Promise<void> {
    parseConfig(text);
    writeText(configPath(this.home), text);
    this.#readFile();
    await this.#updateAgent();
  }

  #readFile(): void {
    const text = readConfigText(this.home);
    if (text !== this.#text) {
      const { language } = this.#config;
      this.#config = parseConfig(text);
      this.#text = text;
      if (this.#config.language !== language) this.#explainFile();
    }
    this.#problem = null;
  }

  async #updateAgent(): Promise<void> {
    if (!this.waiting) return;
    if ((await this.#agent.catch(() => null))?.busy) void this.#replaceWhenIdle();
    else await this.#replaceAgent();
  }

  /** Tells editors about the settings in the user's language. */
  #explainFile(): void {
    const system = Intl.DateTimeFormat().resolvedOptions().locale;
    prepareConfigFile(this.home, locales[this.#config.language ?? pickLanguage([system])]);
  }

  /** Replacing the agent would cut off replies that are in progress, so this waits for them. */
  #replaceWhenIdle(): Promise<void> {
    this.#replacing ??= this.#waitAndReplace().finally(() => {
      this.#replacing = null;
    });
    return this.#replacing;
  }

  async #waitAndReplace(): Promise<void> {
    for (;;) {
      const done = await this.#inTurn(async () => {
        if (this.#stopped) return true;
        if ((await this.#agent).busy) return false;
        await this.#replaceAgent();
        return true;
      });
      if (done) return;
      await sleep(IDLE_CHECK_MS);
    }
  }

  async #replaceAgent(): Promise<void> {
    // If the last one could not start, new settings are the way out.
    const previous = await this.#agent.catch(() => null);
    this.#agentConfig = this.#config;
    this.#agent = Promise.resolve(previous?.stop()).then(() => this.#start());
    await this.#agent;
  }

  /** Runs changes one after another. */
  #inTurn<T>(change: () => Promise<T>): Promise<T> {
    const result = this.#changes.then(change);
    this.#changes = result.catch(() => {});
    return result;
  }
}

/** The agent doesn't use the rest. A new port needs a restart of the app. */
function needsNewAgent(current: Config, next: Config): boolean {
  const used = ({ $schema, language, port, prices, ...rest }: Config) => rest;
  return !isDeepStrictEqual(used(current), used(next));
}
