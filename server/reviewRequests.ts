import { join } from "node:path";
import { z } from "zod";
import type { Problem } from "../shared/problems.ts";
import type { ReviewRequest, ReviewRequests as View } from "../shared/reviews.ts";
import { toProblem } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";
import { QUIET } from "./git.ts";
import { forgeOf } from "./pullRequests.ts";
import { webPlace } from "./repositoryAddress.ts";

const CHECK_INTERVAL_MS = 5 * 60_000;
/** In the words of GitHub */
const ASKED = "is:pr is:open draft:false archived:false";
const ANYHOW = `${ASKED} review-requested:@me`;
/** Not through a team, whose members would all begin with the same */
const PERSONALLY = `${ASKED} user-review-requested:@me`;

const itemSchema = z.object({
  html_url: z.url({ protocol: /^https?$/ }),
  number: z.int(),
  title: z.string(),
  user: z.object({ login: z.string() }).nullish(),
});
const foundSchema = z.object({ items: z.array(itemSchema) });
type Item = z.infer<typeof itemSchema>;

type Runner = {
  /** The addresses of repositories that the user works with */
  repositories: () => string[];
  /** Whether there is a review of a pull request, and whether the user has sent it */
  stateOf: (url: string) => "none" | "open" | "sent";
  /** Whether all automatic work is stopped */
  isPaused: () => boolean;
  /** Whether today's tokens allow it */
  mayStart: () => boolean;
  start: (url: string) => Promise<unknown>;
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
};

type State = {
  automatic: boolean;
  /**
   * The pull requests that the agent doesn't begin with by itself as long as they wait, by server.
   * What waits when a server answers for the first time belongs to them.
   */
  handled: Record<string, string[]>;
};

/** What a server says */
type Answer = { origin: string; requests: Omit<ReviewRequest, "again">[]; problem?: Problem };

/** Knows what others ask the user to review. Finding that out involves no model. */
export class ReviewRequests {
  readonly #path: string;
  readonly #runner: Runner;
  /** Why the agent couldn't begin, by pull request */
  readonly #problems = new Map<string, Problem>();
  #state: State;
  #timer: NodeJS.Timeout | undefined;
  #checks: Promise<void> = Promise.resolve();
  #stopped = false;

  constructor(home: string, runner: Runner) {
    this.#path = join(home, "review-requests.json");
    this.#runner = runner;
    this.#state = JSON.parse(readIfExists(this.#path) ?? '{ "automatic": false, "handled": {} }');
  }

  start(): void {
    this.#timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    void this.check();
  }

  /** What is on its way is dropped, because another agent may keep the list by then. */
  stop(): void {
    this.#stopped = true;
    clearInterval(this.#timer);
  }

  /** What waits for the user, without what the agent has looked at for them */
  async view(): Promise<View> {
    const answers = await this.#ask(ANYHOW);
    return {
      automatic: this.#state.automatic,
      waiting: answers.flatMap(({ requests }) =>
        requests.flatMap((request) => {
          const state = this.#runner.stateOf(request.url);
          return state === "open" ? [] : { ...request, again: state === "sent" };
        }),
      ),
      problems: [...answers.flatMap(({ problem }) => problem ?? []), ...this.#problems.values()],
    };
  }

  /** Whether the agent begins by itself. It leaves what waits already to the user. */
  setAutomatic(automatic: boolean): void {
    this.#save({ automatic, handled: {} });
    void this.check();
  }

  /** Begins with what is new, if the user wants that. */
  check(): Promise<void> {
    this.#checks = this.#checks.then(() => this.#check());
    return this.#checks;
  }

  async #check(): Promise<void> {
    this.#problems.clear();
    if (!this.#state.automatic) return;
    const { handled } = this.#state;
    const answers = await this.#ask(PERSONALLY);
    for (const { origin, requests, problem } of answers) {
      // The user can have changed it in the meantime.
      if (this.#state.handled !== handled || this.#stopped) return;
      if (problem) continue;
      const waiting = requests.map(({ url }) => url);
      const known = handled[origin] ?? waiting;
      // What doesn't wait any more can be asked for again.
      handled[origin] = known.filter((url) => waiting.includes(url));
      for (const url of waiting.filter((url) => !known.includes(url))) {
        if (await this.#handle(url)) handled[origin].push(url);
      }
    }
    if (this.#state.handled === handled) this.#save({ automatic: true, handled });
  }

  /** Returns false if it has its turn later. */
  async #handle(url: string): Promise<boolean> {
    const { isPaused, stateOf, mayStart, start } = this.#runner;
    if (isPaused() || stateOf(url) === "open") return true;
    if (!mayStart()) return false;
    try {
      await start(url);
      return true;
    } catch (error) {
      this.#problems.set(url, toProblem(error));
      return false;
    }
  }

  #ask(query: string): Promise<Answer[]> {
    const { repositories, program } = this.#runner;
    // One repository is enough to sign in to a server.
    const servers = new Map<string, string>();
    for (const address of repositories()) {
      const { origin } = webPlace(address) ?? {};
      if (origin) servers.set(origin, address);
    }
    return Promise.all(
      [...servers].map(async ([origin, address]) => {
        try {
          const forge = await forgeOf(address, { program, env: QUIET });
          const { items } = foundSchema.parse(await forge.search(query));
          return { origin, requests: items.map(toRequest) };
        } catch (error) {
          const detail = `${origin}: ${(error as Error).message}`;
          return { origin, requests: [], problem: { code: "review-requests-unreadable", detail } };
        }
      }),
    );
  }

  #save(state: State): void {
    this.#state = state;
    writeJson(this.#path, state);
  }
}

function toRequest({ html_url: url, number, title, user }: Item): Answer["requests"][number] {
  const [, repository = ""] = /([^/]+)\/pull\/\d+$/.exec(url) ?? [];
  return { url, repository, number, title, author: user?.login ?? "?" };
}
