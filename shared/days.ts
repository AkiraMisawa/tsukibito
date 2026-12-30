// A day is written as yyyy-mm-dd and a time as HH:mm, both as the clock on the wall shows them. Such
// text sorts by time.

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function localDay(date: Date): string {
  const [month, day] = [date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0"));
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Whether a text names a day that exists */
export function isDay(text: string): boolean {
  return /^\d{4}-\d\d-\d\d$/.test(text) && localDay(toDate(text)) === text;
}

/** Noon, because midnight doesn't exist on every day everywhere */
export function toDate(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

export function addDays(day: string, count: number): string {
  const date = toDate(day);
  date.setDate(date.getDate() + count);
  return localDay(date);
}

/** 0 is Sunday. */
export function weekdayOf(day: string): number {
  return toDate(day).getDay();
}

/** The Monday of the same week */
export function mondayOf(day: string): string {
  return addDays(day, -((weekdayOf(day) + 6) % 7));
}

/** Minutes since midnight */
export function toMinutes(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function toTime(minutes: number): string {
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export function minutesOf(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}
