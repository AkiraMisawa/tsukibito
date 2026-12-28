// What was spent on what, shared by the server and the UI.
import type { Provider } from "./chat.ts";

/** The traffic of one conversation with one model on one day */
export type UsageRecord = {
  /** In local time, as yyyy-mm-dd */
  day: string;
  chatId: string;
  /** Expert id, or null for conversations with tsukibito */
  expert: string | null;
  /** Project id, if the conversation belongs to one */
  project?: string;
  model: string;
  provider: Provider;
  /** Set if a Claude plan covers it */
  plan?: boolean;
  /** Whether the work started by itself instead of on a message of the user */
  automatic: boolean;
  /** Set if that was because of comments on a pull request */
  onComments?: boolean;
  /** Tokens sent. What was sent before counts again every time */
  input: number;
  /** The part of `input` that was charged at the cached rate */
  cached: number;
  output: number;
  /** GitHub Copilot AI credits, as far as it has reported them */
  credits: number;
  /** For how many replies and summaries Copilot has reported no credits */
  unreported?: number;
  /** What Claude cost in US dollars, at the prices of the API */
  dollars?: number;
};

/** `cost` is in US dollars, or null if nothing is known of it */
export type PricedUsage = UsageRecord & { cost: number | null };

export type UsageReport = {
  /** The months that have records, as yyyy-mm, newest first */
  months: string[];
  records: PricedUsage[];
};
