import { z } from "zod";
import { withConditions } from "./conditionList.ts";
import { git, type GitOptions } from "./git.ts";
import { webPlace } from "./repositoryAddress.ts";
import { within } from "./repositoryOnWeb.ts";

type Draft = {
  address: string;
  branch: string;
  /** The branch to merge it into */
  base: string;
  title: string;
  description: string;
  /** What the description says about the conditions. See `listConditions` */
  conditions?: string | null;
};

type Place = NonNullable<ReturnType<typeof webPlace>>;

/** Asks GitHub about one repository. Paths begin after the name of the repository. */
export type Forge = {
  owner: string;
  /** The name of the user there */
  account(): Promise<string>;
  json(path: string, body?: object): Promise<unknown>;
  /** Finds pull requests in all repositories on the same server, latest first. */
  search(query: string): Promise<unknown>;
  text(path: string): Promise<string>;
  /** Changes the description of a pull request. */
  describe(number: number, description: string): Promise<void>;
  /** Makes one commit of a pull request, unless it has other commits by now. */
  merge(number: number, sha: string): Promise<void>;
};

export class ForgeError extends Error {
  readonly status: number;

  constructor(origin: string, status: number, reason: string) {
    super(`${origin} answered ${status}: ${reason}`);
    this.status = status;
  }
}

/** How to run Git, which knows the sign-in */
type SignIn = Pick<GitOptions, "program" | "env" | "signal">;

const TIMEOUT_MS = 30_000;

const pullRequestSchema = z.object({
  number: z.int(),
  html_url: z.url({ protocol: /^https?$/ }),
  body: z.string().nullish(),
});
const stateSchema = pullRequestSchema.extend({
  state: z.enum(["open", "closed"]),
  merged_at: z.string().nullish(),
  merge_commit_sha: z.string().nullish(),
});

/** `problem` says why its description isn't up to date. */
type OpenPullRequest = z.infer<typeof pullRequestSchema> & { problem?: string };

/** Signs in to the GitHub that has a repository, as Git does. */
export async function forgeOf(address: string, options: SignIn = {}): Promise<Forge> {
  const place = webPlace(address);
  if (!place) throw new Error("The repository is not on a server");
  const api = apiOf(place.origin);
  const token = await tokenFor(place, options);
  const ask = async (path: string, body?: object, method = body ? "POST" : "GET"): Promise<string> => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
      signal: within(TIMEOUT_MS, options.signal),
    });
    const answer = await response.text();
    if (!response.ok) throw new ForgeError(place.origin, response.status, reasonIn(answer));
    return answer;
  };
  const [owner] = place.path.split("/") as [string];
  const inRepository = (path: string, body?: object) => ask(`/repos/${place.path}${path}`, body);
  return {
    owner,
    account: async () => z.object({ login: z.string() }).parse(JSON.parse(await ask("/user"))).login,
    search: async (q) => {
      const query = new URLSearchParams({ q, sort: "updated", per_page: "50" });
      return JSON.parse(await ask(`/search/issues?${query}`));
    },
    json: async (path, body) => JSON.parse(await inRepository(path, body)),
    text: inRepository,
    describe: async (number, body) => {
      await ask(`/repos/${place.path}/pulls/${number}`, { body }, "PATCH");
    },
    merge: async (number, sha) => {
      await ask(`/repos/${place.path}/pulls/${number}/merge`, { sha, merge_method: "squash" }, "PUT");
    },
  };
}

/**
 * Opens a pull request on GitHub for a published branch, or finds the one it already has. Of the
 * description of that one, only the conditions change.
 */
export async function openPullRequest(draft: Draft, options?: SignIn): Promise<OpenPullRequest> {
  const { address, branch, base, title, description, conditions } = draft;
  const forge = await forgeOf(address, options);
  const [existing] = z.array(pullRequestSchema).parse(await findByBranch(forge, branch, "open"));
  if (existing) {
    if (!conditions) return existing;
    const { number, body } = existing;
    return forge.describe(number, withConditions(body ?? "", conditions)).then(
      () => existing,
      (error: Error) => ({ ...existing, problem: error.message }),
    );
  }
  const body = conditions ? withConditions(description, conditions) : description;
  const created = await forge.json("/pulls", { title, body, head: branch, base });
  return pullRequestSchema.parse(created);
}

/**
 * What became of the last pull request of a branch, or null if there is none. `merged` is the
 * commit on the main branch.
 */
export async function readPullRequest(
  { address, branch }: Pick<Draft, "address" | "branch">,
  options?: SignIn,
): Promise<{ url: string; state: "open" | "merged" | "closed"; merged: string | null } | null> {
  const forge = await forgeOf(address, options);
  const [last] = z.array(stateSchema).parse(await findByBranch(forge, branch, "all"));
  if (!last) return null;
  const { html_url: url, state, merged_at, merge_commit_sha: commit = null } = last;
  return merged_at ? { url, state: "merged", merged: commit } : { url, state, merged: null };
}

function findByBranch(forge: Forge, branch: string, state: "open" | "all"): Promise<unknown> {
  return forge.json(`/pulls?${new URLSearchParams({ head: `${forge.owner}:${branch}`, state })}`);
}

/** GitHub and others name an address to go on when a new branch is pushed. */
export function addressIn(answer: string): string | null {
  return /^remote:\s*(https?:\/\/\S+)/m.exec(answer)?.[1] ?? null;
}

function apiOf(origin: string): string {
  const { protocol, host } = new URL(origin);
  const hasOwnHost = host === "github.com" || host.endsWith(".ghe.com");
  return hasOwnHost ? `${protocol}//api.${host}` : `${origin}/api/v3`;
}

/** The sign-in that Git uses for this place */
async function tokenFor({ origin, path }: Place, options: SignIn): Promise<string> {
  const { protocol, host } = new URL(origin);
  const input = `protocol=${protocol.slice(0, -1)}\nhost=${host}\npath=${path}.git\n\n`;
  const { stdout } = await git(["credential", "fill"], { ...options, input });
  const token = /^password=(.*)$/m.exec(stdout.toString())?.[1];
  if (!token) throw new Error(`Git has no sign-in for ${origin}`);
  return token;
}

/** GitHub says in `message` and `errors` what is wrong. */
function reasonIn(answer: string): string {
  try {
    const { message, errors = [] } = JSON.parse(answer);
    const reasons = (errors as (string | { message?: string })[]).map((error) => {
      return typeof error === "string" ? error : error.message;
    });
    return [message, ...reasons].filter(Boolean).join(". ");
  } catch {
    return "not an answer from GitHub";
  }
}
