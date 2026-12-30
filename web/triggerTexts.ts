import type { Texts } from "../shared/locales/index.ts";
import type { TriggerDraft } from "../shared/triggers.ts";

/** When it starts, and its limits */
export function describeTrigger(trigger: TriggerDraft, texts: Texts, language: string): string[] {
  return [describeStart(trigger, texts, language), ...describeLimits(trigger, texts, language)];
}

export function describeStart(
  { when }: Pick<TriggerDraft, "when">,
  { triggers: texts }: Texts,
  language: string,
): string {
  return when.kind === "files"
    ? texts.files(when.path)
    : texts.schedule(describeDays(when.days, texts, language), when.time);
}

export function describeLimits(
  { effort, maxTokens, maxRunsPerDay }: TriggerDraft,
  { triggers: texts, effort: { levels } }: Texts,
  language: string,
): string[] {
  const limits = texts.limits(maxTokens.toLocaleString(language), maxRunsPerDay);
  return [limits, ...(effort ? [texts.effort(levels[effort])] : [])];
}

/** Monday to Friday, by their numbers */
const WORKDAYS = [1, 2, 3, 4, 5];

export function describeDays(days: number[], texts: Texts["triggers"], language: string): string {
  if (days.length === 0 || days.length === weekdayNames(language).length) return texts.everyDay;
  if (days.length === WORKDAYS.length && WORKDAYS.every((day) => days.includes(day))) return texts.weekdays;
  const names = days.toSorted((a, b) => a - b).map((day) => weekdayNames(language)[day]!);
  return new Intl.ListFormat(language, { type: "unit", style: "short" }).format(names);
}

/** From Sunday to Saturday */
export function weekdayNames(language: string): string[] {
  const format = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  // 4 January 1970 was a Sunday.
  return Array.from({ length: 7 }, (_, day) => format.format(Date.UTC(1970, 0, 4 + day)));
}
