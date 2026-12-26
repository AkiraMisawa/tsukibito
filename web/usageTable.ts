import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import type { PricedUsage } from "../shared/usage.ts";
import type { NumberStyle, Table } from "./table.ts";

export type Grouping = keyof Texts["usagePage"]["groups"];

export type Spent = {
  tokens: number;
  /** null if there is no usage with a known price */
  cost: number | null;
};

type Names = { texts: Texts["usagePage"]; chats: ChatSummary[]; experts: Expert[] };

const TOKENS: NumberStyle = { prefix: "", suffix: "", decimals: 0, grouped: true, signed: false };
export const DOLLARS: NumberStyle = { ...TOKENS, prefix: "$", decimals: 3 };

const MANAGER = "tsukibito";

/** One row per expert, conversation, model or day. The most expensive ones come first. */
export function usageTable(records: PricedUsage[], by: Grouping, names: Names): Table {
  const { groups, columns } = names.texts;
  const header = (text: string, number: NumberStyle | null = null) => ({ header: text, number });
  const rows = [...Map.groupBy(records, (record) => keyOf(record, by)).values()].map((group) => {
    const [total, automatic, own] = [group, ...splitByOrigin(group)].map(spent);
    const labels = labelsOf(group[0]!, by, names);
    const numbers = [
      ...[total!.cost, own!.cost, automatic!.cost],
      ...[total!.tokens, own!.tokens, automatic!.tokens],
    ];
    return {
      texts: [...labels, ...numbers.map(String)],
      numbers: [...labels.map(() => null), ...numbers],
      total: total!,
    };
  });
  if (by === "day") rows.sort((a, b) => a.texts[0]!.localeCompare(b.texts[0]!));
  else rows.sort((a, b) => (b.total.cost ?? 0) - (a.total.cost ?? 0) || b.total.tokens - a.total.tokens);

  return {
    columns: [
      header(groups[by]),
      ...(by === "chat" ? [header(groups.expert)] : []),
      header(columns.cost, DOLLARS),
      header(columns.yourCost, DOLLARS),
      header(columns.automaticCost, DOLLARS),
      header(columns.tokens, TOKENS),
      header(columns.yourTokens, TOKENS),
      header(columns.automaticTokens, TOKENS),
    ],
    rows: rows.map(({ texts, numbers }) => ({ texts, numbers })),
  };
}

export function spent(records: PricedUsage[]): Spent {
  const costs = records.flatMap(({ cost }) => cost ?? []);
  return {
    tokens: sum(records.map(({ input, output }) => input + output)),
    cost: costs.length > 0 ? sum(costs) : null,
  };
}

/** What started by itself, and what the user asked for */
export function splitByOrigin(records: PricedUsage[]): [PricedUsage[], PricedUsage[]] {
  return [records.filter(({ automatic }) => automatic), records.filter(({ automatic }) => !automatic)];
}

function keyOf({ expert, chatId, model, day }: PricedUsage, by: Grouping): string {
  return { expert: expert ?? "", chat: chatId, model, day }[by];
}

function labelsOf(record: PricedUsage, by: Grouping, { texts, chats, experts }: Names): string[] {
  const { expert, chatId, model, day } = record;
  const name = expert ? (experts.find(({ id }) => id === expert)?.name ?? expert) : MANAGER;
  switch (by) {
    case "expert":
      return [name];
    case "chat":
      return [chats.find(({ id }) => id === chatId)?.title ?? texts.deletedChat, name];
    case "model":
      return [model];
    case "day":
      return [day];
  }
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
