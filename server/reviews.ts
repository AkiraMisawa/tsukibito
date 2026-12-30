import { z } from "zod";
import type { PullRequest } from "../shared/pullRequests.ts";
import { ForgeError, type Forge } from "./pullRequests.ts";

/** What a file for the expert may contain at most */
const MAX_LOG_LINES = 80;
const MAX_TEXT = 4_000;
const MAX_FAILED = 10;
const MAX_COMMENTS = 50;

type Check = {
  name: string;
  state: "running" | "passed" | "failed";
  summary: string;
  /** Set if GitHub ran it and has its log */
  job?: number;
};

export type Comment = {
  author: string;
  /** ISO 8601 */
  at: string;
  /** The file and the line, if it is about one */
  place?: string;
  text: string;
  /** Whether it came with an approval */
  approves?: boolean;
  /** Whether someone who works on the repository asks for something with it */
  fromTeam: boolean;
};

/** A pull request as it is on GitHub now */
export type PullRequestView = {
  state: PullRequest["state"];
  /** When it was merged or closed (ISO 8601). null while it is open */
  endedAt: string | null;
  /** The latest commit */
  sha: string;
  /** null if the sign-in may not see them */
  checks: Check[] | null;
  /** Oldest first */
  comments: Comment[];
  approved: boolean;
  /** Whether it conflicts with what others have merged. null while GitHub is still finding out */
  conflicts: boolean | null;
  /** GitHub's word for what is in the way of merging it, such as "blocked" */
  standing: string | null;
};

/** GitHub's words for those who work on a repository, or in the organization that owns it */
const TEAM = ["OWNER", "MEMBER", "COLLABORATOR"];

const user = z.object({ login: z.string(), type: z.string().optional() }).nullable();
const text = z.string().nullish();
/** Who has written something, and what they are to the repository */
const writtenSchema = z.object({ user, body: text, author_association: z.string().optional() });

const pullRequestSchema = z.object({
  state: z.enum(["open", "closed"]),
  merged_at: z.string().nullable(),
  closed_at: z.string().nullish(),
  head: z.object({ sha: z.string() }),
  mergeable: z.boolean().nullish(),
  mergeable_state: z.string().nullish(),
});

const checkRunsSchema = z.object({
  check_runs: z.array(
    z.object({
      id: z.int(),
      name: z.string(),
      status: z.string(),
      conclusion: z.string().nullable(),
      app: z.object({ slug: text }).nullish(),
      output: z.object({ title: text, summary: text }).nullish(),
    }),
  ),
});

const statusesSchema = z.object({
  statuses: z.array(z.object({ context: z.string(), state: z.string(), description: text })),
});

const reviewsSchema = z.array(
  writtenSchema.extend({ id: z.int().optional(), state: z.string(), submitted_at: z.string().optional() }),
);

const commentsSchema = z.array(
  writtenSchema.extend({
    created_at: z.string(),
    path: z.string().optional(),
    line: z.int().nullish(),
    pull_request_review_id: z.int().nullish(),
  }),
);

/** `since` leaves out older comments (ISO 8601). */
export async function lookAt(forge: Forge, number: number, since: string | null): Promise<PullRequestView> {
  const newer = `?per_page=100${since === null ? "" : `&since=${encodeURIComponent(since)}`}`;
  const [pullRequest, reviews, remarks, talk] = await Promise.all([
    forge.json(`/pulls/${number}`).then((answer) => pullRequestSchema.parse(answer)),
    forge.json(`/pulls/${number}/reviews?per_page=100`).then((answer) => reviewsSchema.parse(answer)),
    // The latest ones. `since` could leave out what was written before the review with it was sent.
    forge
      .json(`/pulls/${number}/comments?per_page=100&sort=updated&direction=desc`)
      .then((answer) => commentsSchema.parse(answer).reverse()),
    forge.json(`/issues/${number}/comments${newer}`).then((answer) => commentsSchema.parse(answer)),
  ]);
  const { sha } = pullRequest.head;
  // Whoever approves asks for nothing that has to come first.
  const asksIn = (review: (typeof reviews)[number] | undefined) => review?.state !== "APPROVED";
  const comments = [
    ...reviews.flatMap((review) => {
      return toComment(review, review.submitted_at, asksIn(review)).map((comment) => ({ ...comment, approves: !asksIn(review) }));
    }),
    ...remarks.flatMap((remark) => {
      const { created_at, path, line, pull_request_review_id } = remark;
      const review = reviews.find(({ id }) => id === pull_request_review_id);
      // It may have been written long before the review with it was sent.
      const at = review?.submitted_at ?? created_at;
      return toComment(remark, at, asksIn(review), line ? `${path}:${line}` : path);
    }),
    // Programs report there what the checks say as well.
    ...talk
      .filter(({ user }) => !isProgram(user))
      .flatMap((remark) => toComment(remark, remark.created_at, true)),
  ];
  return {
    state: pullRequest.merged_at ? "merged" : pullRequest.state,
    endedAt: pullRequest.state === "open" ? null : (pullRequest.merged_at ?? pullRequest.closed_at ?? new Date().toISOString()),
    sha,
    checks: await checksOf(forge, sha),
    comments: comments
      .filter(({ at }) => since === null || Date.parse(at) > Date.parse(since))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    approved: isApproved(reviews),
    conflicts: pullRequest.mergeable == null ? null : !pullRequest.mergeable,
    standing: pullRequest.mergeable_state ?? null,
  };
}

/** Nothing if it has no text, or if it hasn't been sent yet. `asks` says whether the author asks for something. */
function toComment(
  { user, body, author_association: relation = "" }: z.infer<typeof writtenSchema>,
  at: string | undefined,
  asks: boolean,
  place?: string,
): Comment[] {
  const text = body?.trim();
  if (!text || !at) return [];
  const fromTeam = asks && TEAM.includes(relation) && !isProgram(user);
  return [{ author: user?.login ?? "?", at, place, text, fromTeam }];
}

function isProgram(author: z.infer<typeof user>): boolean {
  return author?.type === "Bot";
}

/** The checks of GitHub Apps, such as GitHub Actions, and those that other servers report */
async function checksOf(forge: Forge, sha: string): Promise<Check[] | null> {
  const [runs, statuses] = await Promise.all([
    allowed(forge.json(`/commits/${sha}/check-runs?per_page=100`)),
    allowed(forge.json(`/commits/${sha}/status?per_page=100`)),
  ]);
  if (!runs && !statuses) return null;
  return [
    ...(runs ? checkRunsSchema.parse(runs).check_runs : []).map(
      ({ id, name, status, conclusion, app, output }): Check => ({
        name,
        state: status !== "completed" ? "running" : isFailure(conclusion) ? "failed" : "passed",
        summary: [output?.title, output?.summary].filter(Boolean).join("\n"),
        job: app?.slug === "github-actions" ? id : undefined,
      }),
    ),
    ...(statuses ? statusesSchema.parse(statuses).statuses : []).map(
      ({ context, state, description }): Check => ({
        name: context,
        state: state === "pending" ? "running" : state === "success" ? "passed" : "failed",
        summary: description ?? "",
      }),
    ),
  ];
}

/** Some sign-ins may read the code but not the checks. */
async function allowed(answer: Promise<unknown>): Promise<unknown> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof ForgeError && [403, 404].includes(error.status)) return null;
    throw error;
  }
}

function isFailure(conclusion: string | null): boolean {
  return !["success", "neutral", "skipped"].includes(conclusion ?? "");
}

/** What each reviewer has decided last counts. */
function isApproved(reviews: z.infer<typeof reviewsSchema>): boolean {
  const decisions = new Map(
    reviews
      .filter(({ state }) => ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(state))
      .map(({ user, state }) => [user?.login, state]),
  );
  const last = [...decisions.values()];
  return last.includes("APPROVED") && !last.includes("CHANGES_REQUESTED");
}

const CONFLICTS = `## Conflicts

It conflicts with what others have merged, and checks may not run until that is resolved. Get what they have changed with update_copy.`;

/** What the checks and the comments of a pull request say and whether it has conflicts, for the expert to read */
export async function describeNeeds(forge: Forge, title: string, view: PullRequestView): Promise<string> {
  const failed = (view.checks ?? []).filter(({ state }) => state === "failed").slice(0, MAX_FAILED);
  const checks = await Promise.all(
    failed.map(async ({ name, summary, job }) => {
      const log = job === undefined ? "" : await readLog(forge, job);
      return [`### ${name}`, shorten(summary), log && `\`\`\`\n${log}\n\`\`\``].filter(Boolean).join("\n\n");
    }),
  );
  const comments = view.comments.slice(-MAX_COMMENTS).map(({ author, place, text }) => {
    return `### ${author}${place ? `, ${place}` : ""}\n\n${shorten(text)}`;
  });
  if (checks.length + comments.length === 0 && !view.conflicts) return `# ${title}\n\nNothing new.`;
  return [
    `# ${title}`,
    ...(view.conflicts ? [CONFLICTS] : []),
    ...(checks.length > 0 ? ["## Failed checks", ...checks] : []),
    ...(comments.length > 0 ? ["## Comments", ...comments] : []),
  ].join("\n\n");
}

/** The end of a log up to the last error. Empty if it is gone */
async function readLog(forge: Forge, job: number): Promise<string> {
  const log = await forge.text(`/actions/jobs/${job}/logs`).catch(() => "");
  const lines = log
    .replace(/\x1b\[[0-9;]*m/g, "")
    .split(/\r?\n/)
    // Each line begins with the time.
    .map((line) => line.replace(/^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ""));
  const end = lines.findLastIndex((line) => line.startsWith("##[error]")) + 1 || lines.length;
  return lines.slice(Math.max(0, end - MAX_LOG_LINES), end).join("\n").slice(-MAX_TEXT).trim();
}

function shorten(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}
