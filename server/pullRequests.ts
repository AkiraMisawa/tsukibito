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

/** Asks GitHub about one repository. Paths begin after the name of the repository. */
export type Forge = {
  owner: string;
  json(path: string, body?: object): Promise<unknown>;
  text(path: string): Promise<string>;
};

export class ForgeError extends Error {
  readonly status: number;

  constructor(origin: string, status: number, reason: string) {
    super(`${origin} answered ${status}: ${reason}`);
    this.status = status;
  }
}

type ForgeOptions = {
  /** The Git to run, if it isn't the one on the PATH */
  program?: string;
  /** Whether Git must not ask the user to sign in */
  quiet?: boolean;
};

const TIMEOUT_MS = 30_000;

const pullRequestSchema = z.object({
  number: z.int(),
  html_url: z.url({ protocol: /^https?$/ }),
});

type OpenPullRequest = z.infer<typeof pullRequestSchema>;

/** Signs in to the GitHub that has a repository, as Git does. */
export async function forgeOf(address: string, options: ForgeOptions = {}): Promise<Forge> {
  const place = webPlace(address);
  if (!place) throw new Error("The repository is not on a server");
  const root = `${apiOf(place.origin)}/repos/${place.path}`;
  const token = await tokenFor(place, options);
  const text = async (path: string, body?: object): Promise<string> => {
    const response = await fetch(`${root}${path}`, {
      method: body ? "POST" : "GET",
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await response.text();
    if (!response.ok) throw new ForgeError(place.origin, response.status, reasonIn(answer));
    return answer;
  };
  const [owner] = place.path.split("/") as [string];
  return { owner, text, json: async (path, body) => JSON.parse(await text(path, body)) };
}

/**
 * Opens a pull request on GitHub for a published branch, or finds the one it already has.
 * `program` is the Git to run, if it isn't the one on the PATH.
 */
export async function openPullRequest(draft: Draft, program?: string): Promise<OpenPullRequest> {
  const { address, branch, base, title, description } = draft;
  const forge = await forgeOf(address, { program });
  const query = new URLSearchParams({ head: `${forge.owner}:${branch}`, state: "open" });
  const [existing] = z.array(pullRequestSchema).parse(await forge.json(`/pulls?${query}`));
  if (existing) return existing;
  const created = await forge.json("/pulls", { title, body: description, head: branch, base });
  return pullRequestSchema.parse(created);
}

function apiOf(origin: string): string {
  const { protocol, host } = new URL(origin);
  const hasOwnHost = host === "github.com" || host.endsWith(".ghe.com");
  return hasOwnHost ? `${protocol}//api.${host}` : `${origin}/api/v3`;
}

/** The sign-in that Git uses for this place */
async function tokenFor({ origin, path }: Place, { program, quiet }: ForgeOptions): Promise<string> {
  const { protocol, host } = new URL(origin);
  const input = `protocol=${protocol.slice(0, -1)}\nhost=${host}\npath=${path}.git\n\n`;
  // Git Credential Manager would open a window.
  const env = quiet ? { GCM_INTERACTIVE: "never" } : undefined;
  const { stdout } = await git(["credential", "fill"], { input, program, env });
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
