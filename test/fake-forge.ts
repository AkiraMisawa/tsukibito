import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished, vi } from "vitest";
import { git } from "../server/git.ts";
import { home } from "./harness.ts";

type PullRequest = {
  number: number;
  title: string;
  body: string;
  head: string;
  base: string;
  html_url: string;
};

/** What others say about every pull request, in the words of GitHub */
type Opinions = {
  merged_at: string | null;
  check_runs: object[];
  statuses: object[];
  reviews: object[];
  /** On lines of the code */
  comments: object[];
  /** Below the pull request */
  talk: object[];
  /** By the id of the check */
  logs: Record<number, string>;
  /** Whether the sign-in may not see the checks */
  hidesChecks: boolean;
};

export type FakeForge = {
  /** Of the repository acme/pricer */
  address: string;
  pullRequests: PullRequest[];
  opinions: Opinions;
  /** What a file has on a branch, or null */
  read(branch: string, path: string): Promise<string | null>;
  branches(): Promise<string[]>;
  /** What someone else changes on the main branch */
  commit(files: Record<string, string>): Promise<void>;
};

const TOKEN = "test-token";
const FILES = {
  "AGENTS.md": "Keep it short\n",
  "price.txt": "one\ntwo\nthree\n",
};

/**
 * Pretends to be a GitHub of a company for the running test, with one repository that takes the
 * sign-in of Git. `refuses` makes it answer so when someone opens a pull request.
 */
export async function startFakeForge({ refuses }: { refuses?: string } = {}): Promise<FakeForge> {
  const root = join(home, "forge");
  const repository = join(root, "acme", "pricer.git");
  const pullRequests: PullRequest[] = [];
  const opinions: Opinions = {
    ...{ merged_at: null, check_runs: [], statuses: [], reviews: [], comments: [], talk: [] },
    ...{ logs: {}, hidesChecks: false },
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://forge.invalid");
    const answer = (status: number, content: object) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(content));
    };
    const body = Buffer.concat(await req.toArray());
    if (url.pathname.startsWith("/acme/pricer.git/")) {
      const allowed = `Basic ${Buffer.from(`me:${TOKEN}`).toString("base64")}`;
      if (req.headers.authorization !== allowed) {
        res.writeHead(401, { "www-authenticate": 'Basic realm="forge"' });
        return res.end();
      }
      const { status, headers, content } = await runGitBackend(root, req, url, body);
      res.writeHead(status, headers);
      return res.end(content);
    }
    const [, path] = /^\/api\/v3\/repos\/acme\/pricer\/(.+)$/.exec(url.pathname) ?? [];
    if (!path) return answer(404, {});
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return answer(401, { message: "Who?" });
    if (path !== "pulls") return answerAbout(path);
    if (req.method === "GET") {
      const wanted = url.searchParams.get("head");
      return answer(200, pullRequests.filter(({ head }) => `acme:${head}` === wanted));
    }
    if (refuses) return answer(422, { message: "Failed", errors: [{ message: refuses }] });
    const number = pullRequests.length + 1;
    const html_url = `${origin}/acme/pricer/pull/${number}`;
    pullRequests.push({ ...JSON.parse(body.toString()), number, html_url });
    answer(201, { number, html_url });

    async function answerAbout(path: string) {
      const { merged_at, reviews, comments, talk, check_runs, statuses, logs, hidesChecks } = opinions;
      const [, job] = /^actions\/jobs\/(\d+)\/logs$/.exec(path) ?? [];
      if (job) return res.end(logs[Number(job)]);
      if (path.startsWith("commits/")) {
        if (hidesChecks) return answer(403, { message: "Not for you" });
        return answer(200, path.endsWith("/status") ? { statuses } : { check_runs });
      }
      const [, number, part] = /^(?:pulls|issues)\/(\d+)(?:\/(\w+))?$/.exec(path)!;
      if (part) {
        return answer(200, path.startsWith("issues/") ? talk : part === "reviews" ? reviews : comments);
      }
      const { head } = pullRequests[Number(number) - 1]!;
      const { stdout } = await git(["rev-parse", head], { directory: repository });
      const sha = stdout.toString().trim();
      answer(200, { state: merged_at ? "closed" : "open", merged_at, head: { sha } });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // The Git of the user, with a sign-in. Commands may read the settings, but not the sign-in.
  const settings = mkdtempSync(join(tmpdir(), "tsukibito-git-"));
  onTestFinished(() => rmSync(settings, { recursive: true }));
  const signIns = join(home, "git-credentials");
  writeFileSync(signIns, `${origin.replace("//", `//me:${TOKEN}@`)}\n`);
  const config = join(settings, "gitconfig");
  writeFileSync(
    config,
    [
      "[user]\n\tname = Me\n\temail = me@example.com",
      `[credential]\n\thelper = store --file='${signIns.replaceAll("\\", "/")}'`,
      "[core]\n\tautocrlf = false",
      "",
    ].join("\n"),
  );
  vi.stubEnv("GIT_CONFIG_GLOBAL", config);
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");

  await git(["init", "--quiet", "--bare", "--initial-branch=main", repository]);
  await git(["config", "http.receivepack", "true"], { directory: repository });
  writeFileSync(
    join(repository, "hooks", "post-receive"),
    "#!/bin/sh\necho 'Create a pull request by visiting:' >&2\necho '  https://forge.invalid/new' >&2\n",
    { mode: 0o755 },
  );
  const files = join(home, "forge-files");
  await git(["init", "--quiet", "--initial-branch=main", files]);
  const commit = async (contents: Record<string, string>) => {
    for (const [path, content] of Object.entries(contents)) writeFileSync(join(files, path), content);
    await git(["add", "-A"], { directory: files });
    await git(["commit", "--quiet", "-m", "Change"], { directory: files });
    await git(["push", "--quiet", repository, "main"], { directory: files });
  };
  await commit(FILES);

  return {
    address: `${origin}/acme/pricer.git`,
    pullRequests,
    opinions,
    commit,
    read: (branch, path) =>
      git(["show", `${branch}:${path}`], { directory: repository }).then(
        ({ stdout }) => stdout.toString(),
        () => null,
      ),
    branches: async () => {
      const { stdout } = await git(["branch", "--format=%(refname:short)"], { directory: repository });
      return stdout.toString().trim().split("\n");
    },
  };
}

/** The copies of the repository, one for each request to an expert */
export function copies(): string[] {
  const records = JSON.parse(readFileSync(join(home, "requests.json"), "utf8"));
  const requests = Object.values(records) as { workspace: string }[];
  return requests.map(({ workspace }) => join(home, "work", workspace, "pricer"));
}

/** The server that comes with Git speaks CGI. */
async function runGitBackend(root: string, req: IncomingMessage, url: URL, body: Buffer) {
  const process_ = spawn("git", ["http-backend"], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: "1",
      REMOTE_USER: "me",
      REQUEST_METHOD: req.method,
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.slice(1),
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      CONTENT_LENGTH: String(body.length),
      HTTP_CONTENT_ENCODING: String(req.headers["content-encoding"] ?? ""),
      GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
    },
  });
  // It can end before anything was written, because it doesn't read the body of every request.
  process_.stdin.on("error", () => {});
  process_.stdin.end(body);
  const output = Buffer.concat(await process_.stdout.toArray());
  const end = output.indexOf("\r\n\r\n");
  const lines = output.subarray(0, end).toString().split("\r\n");
  const headers = Object.fromEntries(lines.map((line) => line.split(": ", 2)));
  const { Status: status = "200", ...others } = headers;
  return { status: parseInt(status), headers: others, content: output.subarray(end + 4) };
}
