import { addDays, localDay, toDate } from "../shared/days.ts";
import { useLanguage, useTexts } from "./language.ts";

type Due = { due: string | null; dueTime: string | null };

/** How long a task can take, in minutes */
const DURATIONS = [15, 30, 60, 90, 120, 180, 240, 360, 480, 720, 960];

export type TaskTexts = ReturnType<typeof useTaskTexts>;

/** Writes days, times and durations as the screens about tasks show them. */
export function useTaskTexts() {
  const texts = useTexts().tasks;
  const language = useLanguage();
  const today = localDay(new Date());

  const fullDay = (day: string) =>
    toDate(day).toLocaleDateString(language, { month: "short", day: "numeric", weekday: "short" });
  function nameDay(day: string): string {
    if (day === today) return texts.today;
    return day === addDays(today, 1) ? texts.tomorrow : fullDay(day);
  }
  return {
    texts,
    today,
    fullDay,
    nameDay,
    nameDuration: (minutes: number) => texts.duration(Math.floor(minutes / 60), minutes % 60),
    nameDue({ due, dueTime }: Due): string {
      if (!due) return texts.noDue;
      return due < today ? texts.overdue(fullDay(due)) : texts.until(nameDay(due), dueTime);
    },
  };
}

/** Includes the current one, which can be any number. */
export function durationsWith(minutes: number): number[] {
  return [...new Set([...DURATIONS, minutes])].sort((a, b) => a - b);
}
