import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Config, ConfigFile } from "../shared/config.ts";
import { locales, pickLanguage } from "../shared/locales/index.ts";
import type { Problem } from "../shared/problems.ts";
import type { FileChange } from "../shared/chat.ts";
import type { Unshared } from "../shared/sharing.ts";
import { Agent } from "./agent.ts";
import type { AppActions } from "./appActions.ts";
import { personalRepository, sharedExperts } from "./config.ts";
import {
  changeSetting,
  configPath,
  parseConfig,
  prepareConfigFile,
  readConfigText,
  readValues,
} from "./configFile.ts";
import { Calendars } from "./calendars.ts";
import { toProblem, UserError } from "./errors.ts";
import { writeText } from "./files.ts";
import { Glossary } from "./glossary.ts";
import { mcpServers } from "./mcp.ts";
import { Outside } from "./outside.ts";
import { PersonalCopy } from "./personalCopy.ts";
import type { Choice } from "./proposals.ts";
import { SharedCopy } from "./sharedCopy.ts";
import { Speech } from "./speech.ts";
import { Sync } from "./sync.ts";
import { Tasks } from "./tasks.ts";
import type { OpenView } from "./webPage.ts";

/** How often to look at the settings file, and whether a new agent can take over */
const CHECK_MS = 1000;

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
  /** Whether someone has signed in since the agent started */
  #signedIn = false;
  #timer?: NodeJS.Timeout;
  #stopped = false;

  readonly tasks: Tasks;
  readonly calendars: Calendars;
  /** The experts of a team */
  readonly sharing: Sync<SharedCopy>;
  /** The settings and own experts of the user */
  readonly personal: Sync<PersonalCopy>;
  readonly speech: Speech;
  readonly glossary: Glossary;
  readonly outside = new Outside();
  /** What the screens can do, set once there are routes for them */
  actions!: AppActions;
  /** Whether Git is changing files, and the settings file can be incomplete for a moment */
  #isTakingIn = false;

  readonly #openView: OpenView | undefined;

  /** For texts outside of the pages, which can't look at the settings each time they are shown */
  onLanguageChange = (): void => {};

  private constructor(home: string, openView?: OpenView) {
    this.home = home;
    this.#openView = openView;
    this.tasks = new Tasks(home);
    this.calendars = new Calendars(home);
    this.speech = new Speech(home, () => this.#config);
    this.glossary = new Glossary(home);
    const run = (work: () => Promise<void>, needsRest: boolean) => this.#sync(work, needsRest);
    this.sharing = new Sync({
      find: () => {
        const place = sharedExperts(this.#config, home);
        const program = this.#config.gitPath;
        const replaced = join(home, "replaced");
        return place && { id: place.directory, copy: new SharedCopy({ ...place, replaced, program }) };
      },
      isAutomatic: () => this.#config.sharing.autoUpdate,
      run,
    });
    this.personal = new Sync({
      find: () => {
        const place = personalRepository(this.#config, home);
        const program = this.#config.gitPath;
        return place && { id: place.gitDirectory, copy: new PersonalCopy({ ...place, home, program }) };
      },
      isAutomatic: () => true,
      run,
    });
    this.#text = readConfigText(home);
    this.#config = check(this.#text);
    this.#agentConfig = this.#config;
    this.#agent = this.#start();
  }

  static async start(home: string, openView?: OpenView): Promise<Host> {
    const host = new Host(home, openView);
    await host.#agent;
    host.#explainFile();
    // Reads the small file instead of watching it. Editors replace files in different ways, and
    // watching misses a change that comes right after the start.
    host.#timer = setInterval(() => {
      host.refresh();
      host.sharing.check();
      host.personal.check();
    }, CHECK_MS).unref();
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

  /** Whether the agent still runs with earlier settings or accounts */
  get waiting(): boolean {
    return this.#signedIn || needsNewAgent(this.#agentConfig, this.#config);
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
  refresh(): void {
    if (this.#isTakingIn) return;
    try {
      this.#readFile();
    } catch (error) {
      this.#problem = toProblem(error);
    }
    // If the new agent can't start, whoever needs it gets the reason.
    this.#inTurn(() => this.#updateAgent()).catch(() => {});
  }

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

  /** What an expert has and the others don't. null as long as that isn't known */
  async compareExpert(id: string): Promise<Unshared | null> {
    const { experts, secrets } = await this.#agent;
    const { copy } = this.sharing;
    if (!copy?.updatedAt) return null;
    return copy.proposals.compare(experts.place(id), (file) => secrets.holdsSecret(file, null, file.path));
  }

  /** Opens a pull request with files of an expert, because the user asked for it. */
  async proposeExpert(id: string, choice: Choice): Promise<void> {
    const { experts, secrets } = await this.#agent;
    const { name } = experts.get(id);
    const hasSecret = (file: FileChange) => secrets.holdsSecret(file, null, file.path);
    // The others may have merged the last files. They should be here before more are compared.
    if (this.#config.sharing.autoUpdate) await this.sharing.update();
    await this.sharing.use(async (copy, signal) => {
      if (!copy?.updatedAt) throw new UserError("sharing-off");
      await copy.proposals.propose(experts.place(id), name, choice, hasSecret, { signal });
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
    clearInterval(this.#timer);
    this.outside.stop();
    await Promise.all([this.sharing.stop(), this.personal.stop(), this.speech.stop()]);
    await this.#changes;
    await (await this.#agent.catch(() => null))?.stop();
  }

  #start(): Promise<Agent> {
    return Agent.start(this.#config, this.home, {
      onSignedIn: () => {
        this.#signedIn = true;
        this.refresh();
      },
      choices: {
        read: () => this.#config.experts,
        change: (path, value) => this.changeSetting(["experts", ...path], value),
      },
      parallelRequests: () => this.#config.parallelRequests,
      permissions: () => this.#config.permissions,
      tasks: this.tasks,
      settings: { read: () => this.values, change: (path, value) => this.changeSetting(path, value) },
      actions: () => this.actions,
      situation: async () => ({
        workday: this.#config.workday,
        meetings: (await this.calendars.view()).meetings,
        daysOff: this.tasks.list().daysOff,
        now: new Date(),
      }),
      briefParts: () => this.#config.brief.parts,
      diagrams: () => {
        const { diagramsForWork: work, diagramsToShow: show, diagramWishes: wishes } = this.#config;
        return { looks: { work, show }, wishes };
      },
      tokensPerDay: {
        tasks: () => this.#config.taskTokensPerDay,
        reviews: () => this.#config.reviewTokensPerDay,
        comments: () => this.#config.commentTokensPerDay,
      },
      openView: this.#openView,
    });
  }

  #changeAccounts(change: (agent: Agent) => Promise<void>): Promise<void> {
    return this.#inTurn(async () => {
      const agent = await this.#agent;
      if (agent.busy) throw new UserError("busy", undefined, 409);
      await change(agent);
      await this.#replace(agent);
    });
  }

  /** Refuses a text with a mistake and leaves the file as it was. */
  async #save(text: string): Promise<void> {
    check(text);
    writeText(configPath(this.home), text);
    this.#readFile();
    await this.#updateAgent();
  }

  #readFile(): void {
    const text = readConfigText(this.home);
    if (text !== this.#text) {
      const { language } = this.#config;
      this.#config = check(text);
      this.#text = text;
      if (this.#config.language !== language) {
        this.#explainFile();
        this.onLanguageChange();
      }
    }
    this.#problem = null;
  }

  /** Runs `work` on the files of a repository. Returns whether it did. */
  #sync(work: () => Promise<void>, needsRest: boolean): Promise<boolean> {
    return this.#inTurn(async () => {
      const agent = await this.#agent.catch(() => null);
      if (needsRest && agent?.busy) return false;
      this.#isTakingIn = true;
      await work().finally(() => (this.#isTakingIn = false));
      return true;
    });
  }

  /** Stopping the agent would cut off what is in progress. The timer tries again then. */
  async #updateAgent(): Promise<void> {
    // If the last one could not start, new settings are the way out.
    const agent = await this.#agent.catch(() => null);
    if (this.waiting && !this.#stopped && !agent?.busy) await this.#replace(agent);
    // The new settings may let more requests begin.
    else agent?.goOn();
  }

  async #replace(previous: Agent | null): Promise<void> {
    this.#agentConfig = this.#config;
    this.#signedIn = false;
    this.#agent = Promise.resolve(previous?.stop()).then(() => this.#start());
    await this.#agent;
  }

  /** Tells editors about the settings in the user's language. */
  #explainFile(): void {
    const system = Intl.DateTimeFormat().resolvedOptions().locale;
    prepareConfigFile(this.home, locales[this.#config.language ?? pickLanguage([system])]);
  }

  /** Runs changes one after another. */
  #inTurn<T>(change: () => Promise<T>): Promise<T> {
    const result = this.#changes.then(change);
    this.#changes = result.catch(() => {});
    return result;
  }
}

/** Finds every mistake that would keep the agent from starting, while the last one still runs. */
function check(text: string): Config {
  const config = parseConfig(text);
  mcpServers(config);
  return config;
}

/** The agent doesn't use the rest, or asks for it each time. A new port needs a restart of the app. */
function needsNewAgent(current: Config, next: Config): boolean {
  const used = (config: Config) => {
    const { $schema, language, appearance, shortcuts, voice, port, prices, experts, ...others } = config;
    const { parallelRequests, personalRepository, sharing, permissions, ...more } = others;
    const { workday, brief, taskTokensPerDay, reviewTokensPerDay, commentTokensPerDay, ...further } = more;
    const { diagramsForWork, diagramsToShow, diagramWishes, keepAwake, ...rest } = further;
    return { ...rest, repository: sharing.repository };
  };
  return !isDeepStrictEqual(used(current), used(next));
}
