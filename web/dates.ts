/** For example 12/25 08:05. Today shows only the time. */
export function formatMoment(iso: string, language: string): string {
  const date = new Date(iso);
  const time = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  const day = { month: "2-digit", day: "2-digit" } as const;
  const today = date.toDateString() === new Date().toDateString();
  const thisYear = date.getFullYear() === new Date().getFullYear();
  if (today) return date.toLocaleTimeString(language, time);
  if (!thisYear) return date.toLocaleDateString(language, { year: "numeric", ...day });
  return date.toLocaleString(language, { ...day, ...time });
}

/** A time for a grid, which lists every value to filter by. Without the seconds, no text comes twice. */
export function toMinute(iso: string): string {
  return iso.replace(/:\d\d(\.\d+)?Z$/, "Z");
}

/** The current month as yyyy-mm */
export function thisMonth(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
