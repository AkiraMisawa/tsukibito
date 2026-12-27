import type { FileChange } from "./chat.ts";
import { readPatch } from "./patch.ts";
import type { Problem } from "./problems.ts";

/** What is to be said about lines of a pull request */
export type Remark = {
  path: string;
  /** "old" for lines that the pull request removes */
  side: "old" | "new";
  /** The last line, if it is about several */
  line: number;
  /** The first line, if it is about several */
  start: number | null;
  /** Markdown */
  text: string;
};

export type ReviewComment = Remark & {
  id: string;
  /** Whether it is on GitHub. Until then it can be changed */
  sent: boolean;
};

export const decisions = ["comment", "approve", "request-changes"] as const;
export type ReviewDecision = (typeof decisions)[number];

/** What the user thinks of a pull request, before and after it goes to GitHub */
export type Review = {
  /** Of the pull request */
  url: string;
  /** The name of the repository */
  repository: string;
  number: number;
  title: string;
  author: string;
  /** Whether it is the user's own. GitHub then takes only comments */
  isOwn: boolean;
  /** Markdown. What the review says besides the comments */
  summary: string;
  comments: ReviewComment[];
  /** What went to GitHub last */
  sent: { url: string; decision: ReviewDecision; at: string } | null;
};

/** What the page of a review shows */
export type ReviewView = Review & {
  /** What the pull request changes. null until the app has downloaded it */
  files: FileChange[] | null;
};

/** How a review stands, for lists */
export type ReviewStanding = {
  repository: string;
  number: number;
  /** How many comments the user hasn't sent yet */
  drafts: number;
  /** What went to GitHub last */
  sent: ReviewDecision | null;
  /** Changes with everything that the page of the review shows */
  version: number;
};

/** A pull request that someone asks the user to review */
export type ReviewRequest = Pick<Review, "url" | "repository" | "number" | "title" | "author"> & {
  /** Whether the user has sent a review of it before */
  again: boolean;
};

export type ReviewRequests = {
  /** Whether the review agent begins with new ones by itself */
  automatic: boolean;
  /** Those that the agent hasn't looked at, or not since the user has sent a review */
  waiting: ReviewRequest[];
  /** Why some may be missing, or haven't begun */
  problems: Problem[];
};

/** Finds the address of a pull request in a text. */
export function findPullRequest(text: string): { url: string; address: string; number: number } | null {
  const [url, address, number] = /(https?:\/\/[^\s/@]+(?:\/[\w.-]+){2})\/pull\/(\d+)/.exec(text) ?? [];
  return url === undefined ? null : { url, address: `${address}.git`, number: Number(number) };
}

/** The numbers of the lines that a difference shows */
export function linesOf({ content }: FileChange, side: Remark["side"]): Set<number> {
  return new Set(readPatch(content ?? "").flatMap((line) => line[side] ?? []));
}

/** GitHub refuses a whole review if one of its comments is on a line that the difference doesn't show. */
export function hasPlace(files: FileChange[], { path, side, line, start }: Remark): boolean {
  const file = files.find((each) => each.path === path);
  if (!file) return false;
  const lines = linesOf(file, side);
  let next = start ?? line;
  while (next < line && lines.has(next)) next++;
  return next === line && lines.has(line);
}
