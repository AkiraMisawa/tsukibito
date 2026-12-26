import type { Texts } from "../shared/locales/index.ts";
import type { TriggerDraft } from "../shared/triggers.ts";

/** When it starts, and its limits */
export function describeTrigger(
  { when, maxTokens, maxRunsPerDay }: TriggerDraft,
  texts: Texts["triggers"],
  language: string,
): [string, string] {
  const start =
    when.kind === "files"
      ? texts.files(when.path)
      : texts.schedule(describeDays(when.days, texts, language), when.time);
  return [start, texts.limits(maxTokens.toLocaleString(language), maxRunsPerDay)];
}

function describeDays(days: number[], texts: Texts["triggers"], language: string): string {
  if (days.length === 0 || days.length === weekdayNames(language).length) return texts.everyDay;
  const names = days.toSorted((a, b) => a - b).map((day) => weekdayNames(language)[day]!);
  return new Intl.ListFormat(language, { type: "unit", style: "short" }).format(names);
}

/** From Sunday to Saturday */
export function weekdayNames(language: string): string[] {
  const format = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  // 4 January 1970 was a Sunday.
  return Array.from({ length: 7 }, (_, day) => format.format(Date.UTC(1970, 0, 4 + day)));
}
