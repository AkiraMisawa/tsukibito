import type { FileChange } from "./chat.ts";
import type { PatchLine } from "./patch.ts";

/** A comment on lines of a pull request */
export type ReviewComment = {
  id: string;
  path: string;
  /** "old" for lines that the pull request removes */
  side: "old" | "new";
  /** The last line, if it is about several */
  line: number;
  /** The first line, if it is about several */
  start: number | null;
  /** Markdown */
  text: string;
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
};

/** Finds the address of a pull request in a text. */
export function findPullRequest(text: string): { url: string; address: string; number: number } | null {
  const [url, address, number] = /(https?:\/\/[^\s/@]+(?:\/[\w.-]+){2})\/pull\/(\d+)/.exec(text) ?? [];
  return url === undefined ? null : { url, address: `${address}.git`, number: Number(number) };
}

/** Whether a comment belongs below a line */
export function isAt({ side, line }: ReviewComment, patchLine: PatchLine): boolean {
  return patchLine[side] === line;
}
