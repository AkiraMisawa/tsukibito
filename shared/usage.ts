// What was spent on what, shared by the server and the UI.

/** The traffic of one conversation with one model on one day */
export type UsageRecord = {
  /** In local time, as yyyy-mm-dd */
  day: string;
  chatId: string;
  /** Expert id, or null for conversations with tsukibito */
  expert: string | null;
  model: string;
  provider: "azure" | "copilot";
  /** Whether the work started by itself instead of on a message of the user */
  automatic: boolean;
  /** Tokens sent. What was sent before counts again every time */
  input: number;
  /** The part of `input` that was charged at the cached rate */
  cached: number;
  output: number;
  /** GitHub Copilot AI credits */
  credits: number;
};

/** `cost` is in US dollars, or null if the price of the model is not known */
export type PricedUsage = UsageRecord & { cost: number | null };

export type UsageReport = {
  /** The months that have records, as yyyy-mm, newest first */
  months: string[];
  records: PricedUsage[];
};
