import { localDay, mondayOf, toDate } from "../shared/days.ts";
import type { Texts } from "../shared/locales/index.ts";
import type { Week, WeekCount, WeekItem } from "../shared/week.ts";

/** A week in one or two sentences */
export function describeCount({ ended, left, runs, stopped }: WeekCount, isCurrent: boolean, { week: texts }: Texts): string {
  return [texts.sum(ended, left, isCurrent), runs > 0 && texts.runs(runs, stopped)].filter(Boolean).join(" ");
}

export const dayOf = (iso: string): string => localDay(new Date(iso));

/** Such as "Jan 28" */
export const shortDay = (day: string, language: string): string =>
  toDate(day).toLocaleDateString(language, { month: "short", day: "numeric" });

export const nameWeekday = (day: string, language: string, weekday: "short" | "long" = "long"): string =>
  toDate(day).toLocaleDateString(language, { weekday });

/** Since when something is left. In this week, the name of the day is enough */
export function describeSince(since: string, language: string, fullDay: (day: string) => string, { week: texts }: Texts): string {
  const [day, today] = [dayOf(since), localDay(new Date())];
  if (day === today) return texts.sinceToday;
  return texts.since(day >= mondayOf(today) ? nameWeekday(day, language) : fullDay(day));
}

/** What the user can send to others about a week */
export type Report = { name: string; lines: string[] }[];

export function writeReport({ ended, left }: Pick<Week, "ended" | "left">, language: string, { week: texts }: Texts): Report {
  const standing = ({ left, due }: WeekItem) => (left === "late" ? texts.forOthers.late(shortDay(due!, language)) : texts.forOthers[left!]);
  // What was left in an earlier week and has ended since is no news any more.
  const open = left.filter(({ endedAt }) => endedAt === null);
  const line = (title: string, text: string | undefined, note: string) => `${title}${text ? `: ${text}` : ""} (${note})`;
  return [
    {
      name: `${texts.ended} (${ended.length})`,
      lines: ended.map(({ title, conclusion, endedAt }) => line(title, conclusion, shortDay(dayOf(endedAt!), language))),
    },
    { name: `${texts.left} (${open.length})`, lines: open.map((item) => line(item.title, undefined, standing(item))) },
  ];
}

/** For where there is no HTML */
export const reportText = (title: string, report: Report): string =>
  [title, ...report.map(({ name, lines }) => [name, ...lines.map((line) => `- ${line}`)].join("\n"))].join("\n\n");
