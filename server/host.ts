import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { Settings } from "../shared/settings.ts";
import { Agent } from "./agent.ts";
import { loadConfig, type Config } from "./config.ts";
import { UserError } from "./errors.ts";
import { applySettings, saveSettings } from "./settings.ts";

const IDLE_CHECK_MS = 1000;

/** Runs an agent and replaces it when the settings or the accounts change. */
export class Host {
  readonly home: string;
  #config: Config;
  #agent: Promise<Agent>;
  #changes: Promise<unknown> = Promise.resolve();

  private constructor(home: string, config: Config) {
    this.home = home;
    this.#config = config;
    this.#agent = this.#start(config);
  }

  static async start(home: string): Promise<Host> {
    const host = new Host(home, loadConfig(home));
    await host.#agent;
    return host;
  }

  get config(): Config {
    return this.#config;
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

  async changeSettings(settings: Settings): Promise<void> {
    const { file, config } = applySettings(this.home, settings);
    await this.#inTurn(async () => {
      const sameAgent = isDeepStrictEqual(
        { ...config, language: null },
        { ...this.#config, language: null },
      );
      if (!sameAgent) await this.#replaceAgent(config);
      this.#config = config;
      saveSettings(this.home, file);
    });
  }

  async useAccount(id: string): Promise<void> {
    await this.#changeAccounts((agent) => agent.accounts.use(id));
  }

  async signOut(id: string): Promise<void> {
    await this.#changeAccounts((agent) => agent.accounts.signOut(id));
  }

  async stop(): Promise<void> {
    await (await this.#agent).stop();
  }

  /** Stops for good, unless that would cut off a reply. */
  async stopWhenIdle(): Promise<void> {
    await this.#inTurn(async () => {
      checkIdle(await this.#agent);
      await this.stop();
    });
  }

  #start(config: Config): Promise<Agent> {
    return Agent.start(config, this.home, () => void this.#replaceWhenIdle());
  }

  #changeAccounts(change: (agent: Agent) => Promise<void>): Promise<void> {
    return this.#inTurn(async () => {
      const agent = await this.#agent;
      checkIdle(agent);
      await change(agent);
      await this.#replaceAgent(this.#config);
    });
  }

  async #replaceWhenIdle(): Promise<void> {
    while ((await this.#agent).busy) await sleep(IDLE_CHECK_MS);
    await this.#inTurn(() => this.#replaceAgent(this.#config));
  }

  async #replaceAgent(config: Config): Promise<void> {
    const previous = await this.#agent;
    checkIdle(previous);
    this.#agent = previous.stop().then(() => this.#start(config));
    await this.#agent;
  }

  /** Runs changes one after another. */
  #inTurn<T>(change: () => Promise<T>): Promise<T> {
    const result = this.#changes.then(change);
    this.#changes = result.catch(() => {});
    return result;
  }
}

/** Replacing the agent would cut off replies that are in progress. */
function checkIdle(agent: Agent): void {
  if (agent.busy) throw new UserError("busy", undefined, 409);
}
