/** For example 12/25 08:05. Today shows only the time. */
export function formatMoment(iso: string, language: string): string {
  const date = new Date(iso);
  const today = date.toDateString() === new Date().toDateString();
  if (today) return formatTime(iso, language);
  if (!isThisYear(date)) return formatDay(iso, language);
  return date.toLocaleString(language, { ...DAY, ...TIME });
}

/** With the day and the year, for what others may read later */
export const formatExactly = (iso: string, language: string) =>
  new Date(iso).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });

/** For example 12/25, with the year if it is another one */
export function formatDay(iso: string, language: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString(language, { ...(!isThisYear(date) && { year: "numeric" }), ...DAY });
}

/** For example "Fri, Dec 25", with the year if it is another one */
export function nameDate(iso: string, language: string): string {
  const date = new Date(iso);
  const year = isThisYear(date) ? {} : ({ year: "numeric" } as const);
  return date.toLocaleDateString(language, { ...year, month: "short", day: "numeric", weekday: "short" });
}

/** For example 08:05 */
export const formatTime = (iso: string, language: string) => new Date(iso).toLocaleTimeString(language, TIME);

const DAY = { month: "2-digit", day: "2-digit" } as const;
const TIME = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
const isThisYear = (date: Date) => date.getFullYear() === new Date().getFullYear();

/** A time for a grid, which lists every value to filter by. Without the seconds, no text comes twice. */
export function toMinute(iso: string): string {
  return iso.replace(/:\d\d(\.\d+)?Z$/, "Z");
}

/** The current month as yyyy-mm */
export function thisMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** For example "5 min. ago". What is older than a week is shown with its day. */
export function formatAge(iso: string, now: number, language: string): string {
  const age = Math.max(0, now - Date.parse(iso));
  if (age >= 7 * DAY_MS) return formatMoment(iso, language);
  const format = new Intl.RelativeTimeFormat(language, { style: "short", numeric: "auto" });
  // "0 minutes ago" is no way to say it.
  if (age < MINUTE_MS) return format.format(0, "second");
  if (age < HOUR_MS) return format.format(-Math.floor(age / MINUTE_MS), "minute");
  if (age < DAY_MS) return format.format(-Math.floor(age / HOUR_MS), "hour");
  return format.format(-Math.floor(age / DAY_MS), "day");
}
