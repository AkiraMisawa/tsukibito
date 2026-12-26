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

/**
 * Opens a pull request on GitHub for a published branch, or finds the one it already has.
 * `program` is the Git to run, if it isn't the one on the PATH.
 */
export async function openPullRequest(draft: Draft, program?: string): Promise<string> {
  const { address, branch, base, title, description } = draft;
  const place = webPlace(address);
  if (!place) throw new Error("The repository is not on a server");
  const [owner] = place.path.split("/");
  const url = `${apiOf(place.origin)}/repos/${place.path}/pulls`;
  const token = await tokenFor(place, program);
  const ask = async (address: string, body?: object): Promise<unknown> => {
    const response = await fetch(address, {
      method: body ? "POST" : "GET",
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${place.origin} answered ${response.status}: ${reasonIn(text)}`);
    return JSON.parse(text);
  };

  const query = new URLSearchParams({ head: `${owner}:${branch}`, state: "open" });
  const [existing] = z.array(pullRequestSchema).parse(await ask(`${url}?${query}`));
  if (existing) return existing.html_url;
  const created = await ask(url, { title, body: description, head: branch, base });
  return pullRequestSchema.parse(created).html_url;
}

function apiOf(origin: string): string {
  const { protocol, host } = new URL(origin);
  const hasOwnHost = host === "github.com" || host.endsWith(".ghe.com");
  return hasOwnHost ? `${protocol}//api.${host}` : `${origin}/api/v3`;
}

/** The sign-in that Git uses for this place */
async function tokenFor({ origin, path }: Place, program?: string): Promise<string> {
  const { protocol, host } = new URL(origin);
  const input = `protocol=${protocol.slice(0, -1)}\nhost=${host}\npath=${path}.git\n\n`;
  const { stdout } = await git(["credential", "fill"], { input, program });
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
