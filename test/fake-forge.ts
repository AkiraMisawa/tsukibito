import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished, vi } from "vitest";
import { codeOf } from "../server/answers.ts";
import { removeFolder } from "../server/files.ts";
import { git, type GitOutput } from "../server/git.ts";
import { en } from "../shared/locales/en.ts";
import { home } from "./harness.ts";

type PullRequest = {
  number: number;
  user: { login: string };
  title: string;
  body: string;
  head: string;
  base: string;
  html_url: string;
  state: "open" | "closed";
  merged_at: string | null;
  merge_commit_sha?: string;
};

type Files = Record<string, string>;

/** What others say about every pull request, in the words of GitHub */
type Opinions = {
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
  /** What is in the way of merging, such as "blocked" or "dirty" for conflicts. "clean" if nothing is */
  mergeable_state: string;
  /** Why nobody may merge or change the description */
  forbids: string | null;
};

export type FakeForge = {
  /** Of the repository acme/pricer */
  address: string;
  pullRequests: PullRequest[];
  opinions: Opinions;
  /** What the app has sent as reviews, in the words of GitHub */
  sentReviews: object[];
  /** The numbers of the pull requests that wait for the user's review. Sending one takes it out */
  waiting: { personally: number[]; asTeam: number[] };
  /** Someone else opens a pull request that changes these files. null deletes one. */
  propose(title: string, body: string, files: Record<string, string | null>): Promise<PullRequest>;
  /** What a file has on a branch, or null */
  read(branch: string, path: string): Promise<string | null>;
  branches(): Promise<string[]>;
  /** Runs Git in the repository. */
  git(...args: string[]): Promise<GitOutput>;
  /** What someone else changes on the main branch, or on the one of a pull request */
  commit(files: Files, branch?: string): Promise<void>;
  /** Someone merges the last pull request into one commit, with these files as they want them. */
  merge(files?: Files): Promise<void>;
  /** Holds back every answer. Resolves when someone asks, with what lets the answers go. */
  hold(): Promise<() => void>;
  /** Answers nothing anymore. Resolves when someone asks. */
  fallSilent(): Promise<void>;
};

/** What the app brings for every repository */
export const EVERYWHERE = (["architecture", "code"] as const).flatMap((id) => {
  return en.standards.builtIn[id].items.map((item) => ({ id, item }));
});

/** What an agent has to say about the architecture and the code before a review or a change of it counts */
export const ANSWERS = {
  structure: "The price stays in its **own file**.",
  standards: EVERYWHERE.map(({ id, item }, index) => ({
    line: codeOf({ id, item }),
    ...(index === 0
      ? { verdict: "broken", reason: "The price is not the job of this file." }
      : index % 6 < 5
        ? { verdict: "kept", reason: "Looked at price.txt." }
        : { verdict: "unrelated", reason: "It adds none." }),
  })),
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
export async function startFakeForge({
  refuses,
  files: contents = FILES,
}: { refuses?: string; files?: Files } = {}): Promise<FakeForge> {
  // Not in the folder of the app, which is deleted while an answer may still need the repository.
  const root = mkdtempSync(join(tmpdir(), "tsukibito-forge-"));
  const repository = join(root, "acme", "pricer.git");
  const pullRequests: PullRequest[] = [];
  const opinions: Opinions = {
    ...{ check_runs: [], statuses: [], reviews: [], comments: [], talk: [] },
    ...{ logs: {}, hidesChecks: false, mergeable_state: "clean", forbids: null },
  };
  const sentReviews: object[] = [];
  const waiting: FakeForge["waiting"] = { personally: [], asTeam: [] };
  let ignore: (() => void) | null = null;
  let held: (() => Promise<void>) | null = null;

  const answers = new Set<Promise<unknown>>();
  const server = createServer((req, res) => {
    const answer = reply(req, res).finally(() => answers.delete(answer));
    answers.add(answer);
  });
  async function reply(req: IncomingMessage, res: ServerResponse) {
    if (ignore) return ignore();
    await held?.();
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
    const isSignedIn = req.headers.authorization === `Bearer ${TOKEN}`;
    if (url.pathname === "/api/v3/user" && isSignedIn) return answer(200, { login: "me" });
    if (url.pathname === "/api/v3/search/issues" && isSignedIn) {
      const query = url.searchParams.get("q")!.split(" ");
      const numbers = query.includes("user-review-requested:@me")
        ? waiting.personally
        : [...waiting.personally, ...waiting.asTeam];
      return answer(200, { items: numbers.map((number) => pullRequests[number - 1]) });
    }
    const [, path] = /^\/api\/v3\/repos\/acme\/pricer\/(.+)$/.exec(url.pathname) ?? [];
    if (!path) return answer(404, {});
    if (!isSignedIn) return answer(401, { message: "Who?" });
    if (path !== "pulls") return answerAbout(path);
    if (req.method === "GET") {
      const [wanted, state] = ["head", "state"].map((name) => url.searchParams.get(name));
      const found = pullRequests.filter(
        (one) => `acme:${one.head}` === wanted && (state === "all" || one.state === state),
      );
      // The last one comes first.
      return answer(200, found.reverse());
    }
    if (refuses) return answer(422, { message: "Failed", errors: [{ message: refuses }] });
    const number = pullRequests.length + 1;
    const html_url = `${origin}/acme/pricer/pull/${number}`;
    const draft = JSON.parse(body.toString());
    const user = { login: "me" };
    pullRequests.push({ ...draft, number, user, html_url, state: "open", merged_at: null });
    answer(201, { number, html_url });

    async function answerAbout(path: string) {
      const { reviews, comments, talk, check_runs, statuses, logs, hidesChecks } = opinions;
      const { mergeable_state, forbids } = opinions;
      const [, job] = /^actions\/jobs\/(\d+)\/logs$/.exec(path) ?? [];
      if (job) return res.end(logs[Number(job)]);
      if (path.startsWith("commits/")) {
        if (hidesChecks) return answer(403, { message: "Not for you" });
        return answer(200, path.endsWith("/status") ? { statuses } : { check_runs });
      }
      const [, number, part] = /^(?:pulls|issues)\/(\d+)(?:\/(\w+))?$/.exec(path)!;
      if (part === "reviews" && req.method === "POST") {
        const { event } = JSON.parse(body.toString());
        const isOwn = pullRequests[Number(number) - 1]!.user.login === "me";
        if (refuses || (isOwn && event !== "COMMENT")) {
          const errors = [refuses ?? "Can not approve your own pull request"];
          return answer(422, { message: "Unprocessable Entity", errors });
        }
        sentReviews.push(JSON.parse(body.toString()));
        for (const numbers of [waiting.personally, waiting.asTeam]) {
          if (numbers.includes(Number(number))) numbers.splice(numbers.indexOf(Number(number)), 1);
        }
        return answer(200, { html_url: `${origin}/acme/pricer/pull/${number}#review-${sentReviews.length}` });
      }
      if (part === "merge") {
        const { sha, merge_method } = JSON.parse(body.toString());
        const pullRequest = pullRequests[Number(number) - 1]!;
        if (forbids) return answer(405, { message: forbids });
        if (sha !== (await latestOf(pullRequest))) return answer(409, { message: "Head branch was modified" });
        if (req.method !== "PUT" || merge_method !== "squash") return answer(422, {});
        await merge(pullRequest);
        return answer(200, { merged: true });
      }
      if (part) {
        return answer(200, path.startsWith("issues/") ? talk : part === "reviews" ? reviews : comments);
      }
      if (req.method === "PATCH") {
        if (forbids) return answer(403, { message: forbids });
        Object.assign(pullRequests[Number(number) - 1]!, JSON.parse(body.toString()));
      }
      const { head, base, ...known } = pullRequests[Number(number) - 1]!;
      const { stdout } = await git(["rev-parse", head], { directory: repository });
      const sha = stdout.toString().trim();
      const combined = git(["merge-tree", "--write-tree", base, sha], { directory: repository });
      const isMergeable = await combined.then(() => mergeable_state !== "dirty", () => false);
      const mergeable = mergeable_state === "unknown" ? null : isMergeable;
      answer(200, { ...known, head: { sha }, base: { ref: base }, mergeable, mergeable_state });
    }
  }
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(async () => {
    server.close();
    server.closeAllConnections();
    await Promise.allSettled(answers);
    await removeFolder(root);
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // The Git of the user, with a sign-in. Commands may read the settings, but not the sign-in.
  const settings = mkdtempSync(join(tmpdir(), "tsukibito-git-"));
  onTestFinished(() => removeFolder(settings));
  const signIns = join(home, "git-credentials");
  writeFileSync(signIns, `username=me\npassword=${TOKEN}\n`);
  const config = join(settings, "gitconfig");
  writeFileSync(
    config,
    [
      "[user]\n\tname = Me\n\temail = me@example.com",
      // "store" would replace the file after every use. On Windows, whoever reads it just then finds no sign-in.
      `[credential "${origin}"]\n\thelper = "!f() { test \\"$1\\" != get || cat '${signIns.replaceAll("\\", "/")}'; }; f"`,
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
  const inFiles = (...args: string[]) => git(args, { directory: files });
  const commit = async (contents: Files, branch = "main") => {
    // Others may have pushed to it.
    const isThere = await inFiles("ls-remote", "--exit-code", repository, branch).catch(() => null);
    if (isThere) {
      await inFiles("fetch", "--quiet", repository, branch);
      await inFiles("checkout", "--quiet", "-B", branch, "FETCH_HEAD");
    }
    for (const [path, content] of Object.entries(contents)) {
      mkdirSync(dirname(join(files, path)), { recursive: true });
      writeFileSync(join(files, path), content);
    }
    await inFiles("add", "-A");
    await inFiles("commit", "--quiet", "-m", "Change");
    await inFiles("push", "--quiet", repository, branch);
    if (branch !== "main") await inFiles("checkout", "--quiet", "main");
  };
  const propose: FakeForge["propose"] = async (title, body, changes) => {
    const number = pullRequests.length + 1;
    // As from a fork, so that no branch has the commit.
    const head = `refs/pull/${number}/head`;
    await inFiles("checkout", "--quiet", "--detach", "main");
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) rmSync(join(files, path));
      else {
        mkdirSync(dirname(join(files, path)), { recursive: true });
        writeFileSync(join(files, path), content);
      }
    }
    await inFiles("add", "-A");
    await inFiles("commit", "--quiet", "-m", title);
    await inFiles("push", "--quiet", repository, `HEAD:${head}`);
    await inFiles("checkout", "--quiet", "main");
    const about = { number, title, body, head, base: "main", user: { login: "ann" } };
    const html_url = `${origin}/acme/pricer/pull/${number}`;
    pullRequests.push({ ...about, html_url, state: "open", merged_at: null });
    return pullRequests.at(-1)!;
  };
  const latestOf = async ({ head }: Pick<PullRequest, "head">) => {
    return (await git(["rev-parse", head], { directory: repository })).stdout.toString().trim();
  };
  const merge = async (pullRequest: PullRequest, corrections: Files = {}) => {
    await inFiles("fetch", "--quiet", repository, "main");
    await inFiles("checkout", "--quiet", "-B", "main", "FETCH_HEAD");
    await inFiles("fetch", "--quiet", repository, pullRequest.head);
    await inFiles("merge", "--quiet", "--squash", "FETCH_HEAD");
    await commit(corrections);
    const merge_commit_sha = (await inFiles("rev-parse", "HEAD")).stdout.toString().trim();
    const merged_at = new Date().toISOString();
    Object.assign(pullRequest, { state: "closed", merged_at, closed_at: merged_at, merge_commit_sha });
  };
  if (Object.keys(contents).length > 0) await commit(contents);

  return {
    address: `${origin}/acme/pricer.git`,
    pullRequests,
    opinions,
    sentReviews,
    waiting,
    commit,
    propose,
    git: (...args) => git(args, { directory: repository }),
    hold: () => {
      const { promise, resolve: goOn } = Promise.withResolvers<void>();
      return new Promise((resolve) => {
        held = () => {
          resolve(() => {
            held = null;
            goOn();
          });
          return promise;
        };
      });
    },
    fallSilent: () => new Promise((resolve) => (ignore = resolve)),
    merge: (corrections) => merge(pullRequests.at(-1)!, corrections),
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

/** The copies of the repository, one for each request to an expert that has one */
export function copies(): string[] {
  const records = JSON.parse(readFileSync(join(home, "requests.json"), "utf8"));
  const requests = Object.values(records) as { workspace?: string }[];
  return requests.flatMap(({ workspace }) => (workspace ? join(home, "work", workspace, "pricer") : []));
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
