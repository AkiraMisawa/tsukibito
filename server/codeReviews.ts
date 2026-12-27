import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { FileChange } from "../shared/chat.ts";
import {
  findPullRequest,
  hasPlace,
  linesOf,
  type Check,
  type Remark,
  type Review,
  type ReviewComment,
  type ReviewDecision,
  type ReviewStanding,
  type ReviewView,
} from "../shared/reviews.ts";
import { toChecks, withAnswers } from "./answers.ts";
import { shorten } from "./difference.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";
import { forgeOf, type Forge } from "./pullRequests.ts";
import type { Commits, Repositories } from "./repositories.ts";
import { isSameOnWeb, toRepository, type Repository } from "./repositoryAddress.ts";
import { readRules, type RepositoryRules } from "./repositoryRules.ts";
import { lookAt, type PullRequestView } from "./reviews.ts";
import type { Standards } from "./standards.ts";

/** A review that is about to begin */
export type FoundPullRequest = Stored;

type Stored = Review & {
  /** Of the repository */
  address: string;
  /** Names the folder with the copy of the code */
  workspace: string;
  /** What the drafts are about. null until the code was downloaded */
  commits: Commits | null;
  /** How often it was saved */
  version: number;
};

export type Drafts = {
  /** Replaces the one before */
  summary?: string;
  add?: Remark[];
  /** Ids of comments that are not on GitHub yet */
  remove?: string[];
};

/** A pull request with everything that a review needs */
export type OpenedPullRequest = Pick<PullRequestView, "comments" | "checks"> & {
  title: string;
  author: string;
  /** What the author says about it */
  description: string;
  /** The folder with the code as the pull request leaves it */
  directory: string;
  commits: Commits;
  files: FileChange[];
  /** The rules of the repository as they are in `target`, which its author can't change */
  rules: RepositoryRules;
  target: { branch: string; commit: string };
  standards: Check[];
};

const pullRequestSchema = z.object({
  title: z.string(),
  body: z.string().nullish(),
  user: z.object({ login: z.string() }).nullable(),
  base: z.object({ ref: z.string() }),
});

const EVENTS: Record<ReviewDecision, string> = {
  comment: "COMMENT",
  approve: "APPROVE",
  "request-changes": "REQUEST_CHANGES",
};

/**
 * Reviews of pull requests, by the conversation with the review agent. The agent and the user write
 * drafts, which stay on this computer until the user sends them to GitHub.
 */
export class CodeReviews {
  readonly #path: string;
  readonly #repositories: Repositories;
  readonly #standards: Standards;
  readonly #all: Map<string, Stored>;
  /** What each pull request changes, as it was read last */
  readonly #files = new Map<string, FileChange[]>();
  readonly #sending = new Set<string>();

  constructor(home: string, repositories: Repositories, standards: Standards) {
    this.#path = join(home, "reviews.json");
    this.#repositories = repositories;
    this.#standards = standards;
    this.#all = new Map(Object.entries(JSON.parse(readIfExists(this.#path) ?? "{}")));
  }

  has(chatId: string): boolean {
    return this.#all.has(chatId);
  }

  /** The addresses of all repositories with a review */
  get repositories(): string[] {
    return [...this.#all.values()].map(({ address }) => address);
  }

  /** The conversation about a pull request, if there is one */
  chatOf(url: string): string | undefined {
    const wanted = url.toLowerCase();
    return [...this.#all].findLast(([, review]) => review.url.toLowerCase() === wanted)?.[0];
  }

  /** What code the review agent looks at, and where */
  placeOf(chatId: string): { repository: Repository; workspace: string } {
    const { address, repository: name, workspace } = this.#get(chatId);
    return { repository: { name, address }, workspace };
  }

  /**
   * Finds the pull request that a text names. `known` are repositories that experts work with, so
   * that nothing is downloaded twice, and Git signs in as it does for them.
   */
  async find(text: string, known: Repository[]): Promise<Stored> {
    const found = findPullRequest(text);
    if (!found) throw new UserError("no-pull-request");
    const { url, number } = found;
    const { name, address } =
      known.find((one) => isSameOnWeb(one.address, found.address)) ?? toRepository(found.address, "");
    try {
      const forge = await this.#forge(url);
      const { title, user } = pullRequestSchema.parse(await forge.json(`/pulls/${number}`));
      const author = user?.login ?? "?";
      // Without an answer, GitHub decides what the user can send.
      const isOwn = (await forge.account().catch(() => null)) === author;
      return {
        ...{ url, repository: name, number, title, author, isOwn, address },
        ...{ summary: "", comments: [], structure: "", checks: [], rules: [] },
        ...{ sent: null, commits: null, version: 0 },
        workspace: randomUUID().slice(0, 8),
      };
    } catch (error) {
      throw new UserError("pull-request-unreadable", (error as Error).message);
    }
  }

  add(chatId: string, review: Stored): void {
    this.#save(chatId, review);
  }

  /** Downloads the latest state of the pull request, and what others have said about it. */
  async open(chatId: string): Promise<OpenedPullRequest> {
    const { url, number, repository: name, address, workspace } = this.#get(chatId);
    const standards = this.#standards.forRepository(address);
    const forge = await this.#forge(url);
    const [pullRequest, { comments, checks: pipelines }] = await Promise.all([
      forge.json(`/pulls/${number}`).then((answer) => pullRequestSchema.parse(answer)),
      lookAt(forge, number, null),
    ]);
    const repository = { name, address };
    const branch = pullRequest.base.ref;
    const opened = await this.#repositories.openPullRequest(workspace, repository, {
      number,
      base: branch,
      // Not the name of the repository alone: a folder "skills" would give the agent new ones.
      folder: `${name}-${number}`,
    });
    const { directory, commits, target: commit } = opened;
    const files = await this.#repositories.difference(repository, commits);
    const changed = files.map(({ path }) => path);
    const rules = await readRules(this.#repositories, repository, { commit, changed });
    this.#files.set(chatId, files);
    const before = this.#get(chatId);
    // What the agent has said holds for the code that it has seen.
    const isSame = isDeepStrictEqual(before.commits, commits);
    const checks = toChecks(standards).map((check) => {
      const known = before.checks.find(({ id, item }) => id === check.id && item === check.item);
      return isSame && known ? known : check;
    });
    this.#save(chatId, {
      ...{ ...before, commits, checks },
      structure: isSame ? before.structure : "",
      rules: [...rules.reviews.map(({ path }) => path), ...rules.rules],
    });
    const { title, body, user } = pullRequest;
    return {
      ...{ title, author: user?.login ?? "?", description: body?.trim() ?? "" },
      ...{ directory, commits, files, comments, checks: pipelines },
      ...{ rules, target: { branch, commit }, standards: checks },
    };
  }

  /** For the page */
  async view(chatId: string): Promise<ReviewView> {
    const { address: _, workspace: __, version: ___, commits, ...review } = this.#get(chatId);
    const files = commits && (await this.#readFiles(chatId)).map(shorten);
    return { ...review, files };
  }

  standing(chatId: string): ReviewStanding | undefined {
    const review = this.#all.get(chatId);
    if (!review) return undefined;
    const { repository, number, comments, sent, version } = review;
    const drafts = comments.filter((comment) => !comment.sent).length;
    return { repository, number, drafts, sent: sent?.decision ?? null, version };
  }

  /** The drafts as they are now, which the user may have changed */
  drafts(chatId: string): Pick<Review, "summary" | "comments"> {
    const { summary, comments } = this.#get(chatId);
    return { summary, comments: comments.filter(({ sent }) => !sent) };
  }

  /** Keeps what the agent says about the architecture and the standards. Returns all of it. */
  answer(
    chatId: string,
    { structure, answers }: { structure?: string; answers?: Parameters<typeof withAnswers>[1] },
  ): Pick<Review, "structure" | "checks"> {
    const review = this.#get(chatId);
    if (!review.commits) throw new Error("Call read_pull_request first");
    const said = {
      structure: structure ?? review.structure,
      checks: withAnswers(review.checks, answers),
    };
    this.#save(chatId, { ...review, ...said });
    return said;
  }

  /** Changes the drafts. If anything in it is wrong, nothing changes. */
  async draft(chatId: string, { summary, add = [], remove = [] }: Drafts): Promise<void> {
    if (add.length > 0) {
      const files = await this.#readFiles(chatId);
      for (const remark of add) checkPlace(files, remark);
    }
    const review = this.#get(chatId);
    for (const id of remove) findDraft(review, id);
    const added = add.map((remark) => ({ id: randomUUID().slice(0, 8), ...remark, sent: false }));
    this.#save(chatId, {
      ...review,
      summary: summary ?? review.summary,
      comments: [...review.comments.filter(({ id }) => !remove.includes(id)), ...added],
    });
  }

  changeComment(chatId: string, id: string, text: string): void {
    const review = this.#get(chatId);
    const { comments } = review;
    const draft = findDraft(review, id);
    this.#save(chatId, {
      ...review,
      comments: comments.map((each) => (each === draft ? { ...draft, text } : each)),
    });
  }

  /** Puts all drafts on GitHub, as one review of the user. */
  async send(chatId: string, decision: ReviewDecision): Promise<void> {
    const files = await this.#readFiles(chatId);
    const { url, number, commits, summary, comments } = this.#get(chatId);
    const drafts = comments.filter(({ sent }) => !sent);
    if (!commits || this.#sending.has(chatId)) throw new UserError("bad-request", undefined, 409);
    // GitHub takes nothing else without a text.
    if (decision !== "approve" && !summary.trim()) throw new UserError("review-without-summary");
    // The author may have changed the lines since.
    const lost = drafts.find((draft) => !hasPlace(files, draft));
    if (lost) throw new UserError("comment-misplaced", `${lost.path}:${lost.line}`, 409);
    this.#sending.add(chatId);
    try {
      const forge = await this.#forge(url);
      const answer = await forge.json(`/pulls/${number}/reviews`, {
        ...{ commit_id: commits.to, event: EVENTS[decision], body: summary },
        comments: drafts.map(toRemark),
      });
      const { html_url } = z.object({ html_url: z.url({ protocol: /^https?$/ }) }).parse(answer);
      const review = this.#get(chatId);
      this.#save(chatId, {
        ...review,
        summary: "",
        comments: review.comments.map((each) => {
          return drafts.some(({ id }) => id === each.id) ? { ...each, sent: true } : each;
        }),
        sent: { url: html_url, decision, at: new Date().toISOString() },
      });
    } catch (error) {
      throw new UserError("review-not-sent", (error as Error).message);
    } finally {
      this.#sending.delete(chatId);
    }
  }

  forget(chatId: string): void {
    this.#files.delete(chatId);
    if (this.#all.delete(chatId)) writeJson(this.#path, Object.fromEntries(this.#all));
  }

  async #readFiles(chatId: string): Promise<FileChange[]> {
    const known = this.#files.get(chatId);
    if (known) return known;
    const { repository: name, address, commits } = this.#get(chatId);
    if (!commits) throw new Error("Call read_pull_request first");
    const files = await this.#repositories.difference({ name, address }, commits);
    this.#files.set(chatId, files);
    return files;
  }

  /** The address of the page has the sign-in for the web, also where Git uses SSH. */
  #forge(url: string): Promise<Forge> {
    return forgeOf(findPullRequest(url)!.address, { program: this.#repositories.program });
  }

  #get(chatId: string): Stored {
    const review = this.#all.get(chatId);
    if (!review) throw new UserError("chat-not-found", undefined, 404);
    return review;
  }

  #save(chatId: string, review: Stored): void {
    this.#all.set(chatId, { ...review, version: review.version + 1 });
    writeJson(this.#path, Object.fromEntries(this.#all));
  }
}

function findDraft({ comments }: Review, id: string): ReviewComment {
  const draft = comments.find((comment) => comment.id === id && !comment.sent);
  if (!draft) throw new UserError("comment-not-found", id, 404);
  return draft;
}

/** Says where a comment can stand if it can't stand there. */
function checkPlace(files: FileChange[], remark: Remark): void {
  if (hasPlace(files, remark)) return;
  const { path, side, line, start } = remark;
  const file = files.find((each) => each.path === path);
  if (!file) throw new Error(`${path} is not among the changed files`);
  const lines = [...linesOf(file, side)];
  const place = start === null ? `Line ${line}` : `Lines ${start} to ${line}`;
  const where = lines.length > 0 ? `It has ${ranges(lines)}` : "It has none";
  throw new Error(`${place} of ${path} (${side}) can't get a comment, only lines in the difference. ${where}`);
}

/** Such as 1-3, 8 */
function ranges(lines: number[]): string {
  const parts: [number, number][] = [];
  for (const line of lines) {
    const last = parts.at(-1);
    if (last?.[1] === line - 1) last[1] = line;
    else parts.push([line, line]);
  }
  return parts.map(([first, last]) => (first === last ? first : `${first}-${last}`)).join(", ");
}

/** A comment in the words of GitHub */
function toRemark({ path, side, line, start, text }: ReviewComment) {
  const sides = { old: "LEFT", new: "RIGHT" };
  return {
    ...{ path, line, side: sides[side], body: text },
    ...(start !== null && start < line && { start_line: start, start_side: sides[side] }),
  };
}
