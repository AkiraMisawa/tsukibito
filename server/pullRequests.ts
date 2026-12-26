import { z } from "zod";
import { git } from "./git.ts";
import { webPlace } from "./repositoryAddress.ts";

type Draft = {
  address: string;
  branch: string;
  /** The branch to merge it into */
  base: string;
  title: string;
  description: string;
};

type Place = NonNullable<ReturnType<typeof webPlace>>;

const TIMEOUT_MS = 30_000;

const pullRequestSchema = z.object({ html_url: z.url({ protocol: /^https?$/ }) });
const stateSchema = pullRequestSchema.extend({
  state: z.enum(["open", "closed"]),
  merged_at: z.string().nullish(),
  merge_commit_sha: z.string().nullish(),
});

/** How to run Git, which knows the sign-in */
type GitOptions = {
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
  env?: Record<string, string>;
};

/** Opens a pull request on GitHub for a published branch, or finds the one it already has. */
export async function openPullRequest(draft: Draft, options: GitOptions = {}): Promise<string> {
  const { address, branch, base, title, description } = draft;
  const ask = await signIn(address, options);
  const [existing] = z.array(pullRequestSchema).parse(await ask({ head: branch, state: "open" }));
  if (existing) return existing.html_url;
  const created = await ask({}, { title, body: description, head: branch, base });
  return pullRequestSchema.parse(created).html_url;
}

/**
 * What became of the last pull request of a branch, or null if there is none. `merged` is the
 * commit on the main branch.
 */
export async function readPullRequest(
  { address, branch }: Pick<Draft, "address" | "branch">,
  options: GitOptions = {},
): Promise<{ url: string; state: "open" | "merged" | "closed"; merged: string | null } | null> {
  const ask = await signIn(address, options);
  const [last] = z.array(stateSchema).parse(await ask({ head: branch, state: "all" }));
  if (!last) return null;
  const { html_url: url, state, merged_at, merge_commit_sha: commit = null } = last;
  return merged_at ? { url, state: "merged", merged: commit } : { url, state, merged: null };
}

/** Returns a function that lists the pull requests of a repository, or creates one with a body. */
async function signIn(address: string, options: GitOptions) {
  const place = webPlace(address);
  if (!place) throw new Error("The repository is not on a server");
  const [owner] = place.path.split("/");
  const url = `${apiOf(place.origin)}/repos/${place.path}/pulls`;
  const token = await tokenFor(place, options);
  return async (find: { head?: string; state?: string }, body?: object): Promise<unknown> => {
    const query = find.head ? `?${new URLSearchParams({ ...find, head: `${owner}:${find.head}` })}` : "";
    const response = await fetch(`${url}${query}`, {
      method: body ? "POST" : "GET",
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${place.origin} answered ${response.status}: ${reasonIn(text)}`);
    return JSON.parse(text);
  };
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
async function tokenFor({ origin, path }: Place, options: GitOptions): Promise<string> {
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
    return [message, ...errors.map((error: { message?: string }) => error.message)]
      .filter(Boolean)
      .join(". ");
  } catch {
    return "not an answer from GitHub";
  }
}
