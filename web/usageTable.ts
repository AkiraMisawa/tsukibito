import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import type { Project } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { formatNumber, type NumberStyle, type Table } from "./table.ts";

export type Grouping = keyof Texts["usagePage"]["groups"];

export type Spent = {
  tokens: number;
  /** null if there is no usage with a known price */
  cost: number | null;
  /** Whether that is all of the cost */
  complete: boolean;
};

type Named = Pick<Expert | Project, "id" | "name">;
type Names = { texts: Texts; chats: ChatSummary[]; experts: Named[]; projects: Named[] };

const TOKENS: NumberStyle = { prefix: "", suffix: "", decimals: 0, grouped: true, signed: false };
const DOLLARS: NumberStyle = { ...TOKENS, prefix: "$", decimals: 3 };
const PERCENT: NumberStyle = { ...TOKENS, suffix: "%" };

/** One row per expert, project, conversation, model or day. The most expensive ones come first. Without prices, tokens take the place of the cost. */
export function usageTable(records: PricedUsage[], by: Grouping, names: Names): Table {
  const { groups, columns } = names.texts.usagePage;
  const priced = records.some(({ cost }) => cost !== null);
  const showUnreported = unreportedIn(records) > 0;
  const rows = [...Map.groupBy(records, (record) => keyOf(record, by)).values()].map((group) => {
    // Where nothing was used the cost is known to be 0.
    const [total, automatic, own] = [group, ...splitByOrigin(group)].map((records) =>
      records.length > 0 ? spent(records) : { tokens: 0, cost: 0, complete: true },
    );
    const labels = labelsOf(group[0]!, by, names);
    const numbers = [
      ...(priced
        ? [total!.cost, own!.cost, automatic!.cost, total!.tokens]
        : [total!.tokens, own!.tokens, automatic!.tokens]),
      ...(showUnreported ? [unreportedIn(group)] : []),
    ];
    return {
      texts: [...labels, ...numbers.map((number) => String(number ?? ""))],
      numbers: [...labels.map(() => null), ...numbers],
      total: total!,
    };
  });
  if (by === "day") rows.sort((a, b) => a.texts[0]!.localeCompare(b.texts[0]!));
  else rows.sort(mostFirst);

  return {
    columns: [
      header(groups[by]),
      ...(by === "chat" ? [header(groups.expert)] : []),
      ...(priced
        ? [
            header(columns.cost, DOLLARS),
            header(columns.yourCost, DOLLARS),
            header(columns.automaticCost, DOLLARS),
            header(columns.tokens, TOKENS),
          ]
        : [
            header(columns.tokens, TOKENS),
            header(columns.yourTokens, TOKENS),
            header(columns.automaticTokens, TOKENS),
          ]),
      ...(showUnreported ? [header(columns.unreported, TOKENS)] : []),
    ],
    rows: rows.map(({ texts, numbers }) => ({ texts, numbers })),
  };
}

/** One row per conversation, with how much of what was sent came from the cache */
export function conversationTable(records: PricedUsage[], names: Names): Table {
  const { groups, columns } = names.texts.usagePage;
  const priced = records.some(({ cost }) => cost !== null);
  const rows = [...Map.groupBy(records, ({ chatId }) => chatId).values()]
    .map((group) => ({ group, total: spent(group) }))
    .sort(mostFirst);
  return {
    columns: [
      header(groups.chat),
      header(groups.expert),
      ...(priced ? [header(columns.cost, DOLLARS)] : []),
      header(columns.tokens, TOKENS),
      header(columns.cached, PERCENT),
    ],
    rows: rows.map(({ group, total: { cost, tokens } }) => {
      const labels = labelsOf(group[0]!, "chat", names);
      const share = percent(addUp(group, "cached"), addUp(group, "input"));
      const numbers = [...(priced ? [cost] : []), tokens, share];
      return {
        texts: [...labels, ...numbers.map((number) => String(number ?? ""))],
        numbers: [...labels.map(() => null), ...numbers],
      };
    }),
  };
}

export type TokenKind = "cached" | "fresh" | "answers";

/** What the tokens were, with the share of each in percent */
export function tokenKinds(records: PricedUsage[]): { kind: TokenKind; tokens: number; share: number }[] {
  const [input, cached, answers] = [addUp(records, "input"), addUp(records, "cached"), addUp(records, "output")];
  const kinds = [["cached", cached], ["fresh", input - cached], ["answers", answers]] as const;
  return kinds.map(([kind, tokens]) => ({ kind, tokens, share: percent(tokens, input + answers) }));
}

export function spent(records: PricedUsage[]): Spent {
  const costs = records.flatMap(({ cost }) => cost ?? []);
  return {
    tokens: addUp(records, "input") + addUp(records, "output"),
    cost: costs.length > 0 ? sum(costs) : null,
    complete: records.every(hasFullCost),
  };
}

/** How many replies and summaries have no cost, because Copilot has not reported it */
export function unreportedIn(records: PricedUsage[]): number {
  return sum(records.map(({ unreported = 0 }) => unreported));
}

function hasFullCost({ cost, unreported }: PricedUsage): boolean {
  return cost !== null && !unreported;
}

/** The cost, or the tokens if no price is known. Those are rough where they are only mentioned, and exact where the user looks them up. */
export function formatSpent(
  { cost, tokens, complete }: Spent,
  texts: Texts,
  language: string,
  precision: "rough" | "exact",
): string {
  if (cost !== null) return complete ? formatDollars(cost) : texts.usagePage.atLeast(formatDollars(cost));
  const count = precision === "rough" ? formatRoughly(tokens, language) : tokens.toLocaleString(language);
  return texts.usagePage.tokens(count);
}

/** A count in two digits, in the units of the language, such as 28K */
export function formatRoughly(count: number, language: string): string {
  return count.toLocaleString(language, { notation: "compact", maximumSignificantDigits: 2, useGrouping: true });
}

export function formatDollars(amount: number, decimals = 2): string {
  return formatNumber(amount, { ...DOLLARS, decimals });
}

/** What the use that a Claude plan covers would have cost otherwise */
export function coveredByPlan(records: PricedUsage[]): number {
  return sum(records.map(({ plan, dollars = 0 }) => (plan ? dollars : 0)));
}

export type Bar = { name: string; own: number; automatic: number };

/** The experts that used the most, and the rest as one. In dollars if they say how much each used, otherwise in tokens */
export function usageBars(
  records: PricedUsage[],
  { texts, experts }: Names,
  most = 7,
): { inDollars: boolean; bars: Bar[] } {
  const inDollars = records.every((record) => hasFullCost(record) && !record.plan);
  const amount = (records: PricedUsage[]) => {
    const { cost, tokens } = spent(records);
    return inDollars ? (cost ?? 0) : tokens;
  };
  const toBar = (name: string, records: PricedUsage[]): Bar => {
    const [automatic, own] = splitByOrigin(records).map(amount);
    return { name, own: own!, automatic: automatic! };
  };
  const groups = [...Map.groupBy(records, ({ expert }) => expert)]
    .map(([expert, records]) => ({ expert, records, amount: amount(records) }))
    .sort((a, b) => b.amount - a.amount);
  const rest = groups.slice(most).flatMap(({ records }) => records);
  return {
    inDollars,
    bars: [
      ...groups
        .slice(0, most)
        .map(({ expert, records }) => toBar(nameOf(expert, texts, experts), records)),
      ...(rest.length > 0 ? [toBar(texts.usagePage.others, rest)] : []),
    ],
  };
}

/** What started by itself, and what the user asked for */
export function splitByOrigin(records: PricedUsage[]): [PricedUsage[], PricedUsage[]] {
  return [records.filter(({ automatic }) => automatic), records.filter(({ automatic }) => !automatic)];
}

function keyOf({ expert, project, chatId, model, day }: PricedUsage, by: Grouping): string {
  return { expert: expert ?? "", project: project ?? "", chat: chatId, model, day }[by];
}

function labelsOf(record: PricedUsage, by: Grouping, names: Names): string[] {
  const { texts, chats, experts, projects } = names;
  const { expert, project, chatId, model, day } = record;
  const name = nameOf(expert, texts, experts);
  switch (by) {
    case "expert":
      return [name];
    case "project":
      // Its id is made of its name, so it tells which one it was.
      return [projects.find(({ id }) => id === project)?.name ?? project ?? texts.project.outside];
    case "chat":
      return [chats.find(({ id }) => id === chatId)?.title ?? texts.usagePage.deletedChat, name];
    case "model":
      return [model];
    case "day":
      return [day];
  }
}

function nameOf(expert: string | null, texts: Texts, experts: Named[]): string {
  if (!expert) return texts.manager;
  return experts.find(({ id }) => id === expert)?.name ?? expert;
}

function header(text: string, number: NumberStyle | null = null) {
  return { header: text, number };
}

/** The most expensive ones first. Without prices, tokens take the place of the cost. */
function mostFirst(a: { total: Spent }, b: { total: Spent }): number {
  return (b.total.cost ?? 0) - (a.total.cost ?? 0) || b.total.tokens - a.total.tokens;
}

function percent(part: number, all: number): number {
  return Math.round((100 * part) / (all || 1));
}

function addUp(records: PricedUsage[], key: "input" | "cached" | "output"): number {
  return sum(records.map((record) => record[key]));
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
