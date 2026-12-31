import type { Blocked } from "./conditions.ts";

/** What tsukibito or an expert has the user decide, all on one card */
export type Inquiry = {
  id: string;
  questions: InquiryQuestion[];
  /** Set instead of questions if it is about conditions that can't be verified */
  blocked?: Blocked;
  /** ISO 8601 */
  askedAt: string;
  /** How many messages the user had sent by then in each conversation that shows it. It stays in that place */
  after: Record<string, number>;
};

export type InquiryQuestion = {
  question: string;
  options: InquiryOption[];
  /** Headers of a table, that of the labels first. The user then takes any number of its rows */
  columns?: string[];
  /** Why the recommended ones are the best */
  reason: string;
};

export type InquiryOption = {
  label: string;
  /** What follows from it */
  effect?: string;
  /** The other cells of its row */
  values?: string[];
  recommended?: boolean;
};

/** Something that was said before, which a message is about */
export type Quote = {
  text: string;
  /** The name of who said it, if the message goes to someone else */
  from?: string;
  /** Whether these are steps that the user has allowed, so that the message says nothing else */
  allowed?: boolean;
};

/** What the user has added to a message from a file of the project */
export type FilePart = {
  /** Such as files/report.md */
  file: string;
  /** How the part begins, in Markdown, or where cells are and what they show. Not set for the whole file */
  text?: string;
};

/** The same from a page in the browser beside the conversation */
export type PagePart = {
  /** Its address */
  page: string;
  /** Where the part is there, as a selector of CSS */
  at: string;
  /** What it says, which can be nothing */
  text: string;
};

/** The same from what is different in a copy of a repository */
export type LinesPart = {
  /** The file, with the name of the repository in front of its path */
  change: string;
  /** The first and the last line, such as "8-13", or only one */
  lines: string;
  /** Set if none of them is in the new version. Their numbers are those of the version before then */
  gone?: true;
  /** The lines, each behind a "+" if it is new, a "-" if it is gone, or a space */
  text: string;
  /** What the user says about just these lines */
  note?: string;
  /** The number of that note once it is sent. See `LineNote` */
  id?: number;
};

/** What stands beside the conversation while the user writes, which they can call "this" */
export type OpenPart = {
  /** Its address in the app, such as "#usage", or the name of a file */
  open: string;
  title: string;
  /** What is selected in it. Not set if nothing is */
  text?: string;
};

export type AddedPart = FilePart | PagePart | LinesPart | OpenPart;

/** What the user has said to an expert in a conversation of tsukibito */
export type Reply = { text: string; quote?: Quote; parts?: AddedPart[] };
