/** What tsukibito or an expert has the user decide, all on one card */
export type Inquiry = {
  id: string;
  questions: InquiryQuestion[];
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
  /** The file that it stands in, or the name of who said it if the message goes to someone else */
  from?: string;
  /** Whether these are steps that the user has allowed, so that the message says nothing else */
  allowed?: boolean;
};

/** What the user has said to an expert in a conversation of tsukibito */
export type Reply = { text: string; quote?: Quote };
