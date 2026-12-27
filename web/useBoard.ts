import { useCallback, useEffect, useMemo, useState } from "react";
import type { CalendarView } from "../shared/calendar.ts";
import { localDay } from "../shared/days.ts";
import { lateTasks, makePlan, type Plan, type Situation } from "../shared/plan.ts";
import type { Task, TaskView } from "../shared/tasks.ts";
import { fetchCalendars } from "./api.ts";

/** The server reads a calendar again only if that was some minutes ago. */
const REFRESH_INTERVAL_MS = 60_000;

/** The tasks, and what the plan makes of them now */
export type Board = Pick<CalendarView, "calendars"> & {
  tasks: Task[];
  open: Task[];
  situation: Situation;
  today: string;
  plan: Plan;
  /** The tasks that the plan ends too late */
  late: Set<Task>;
};

/** Makes the plan again when a task or a meeting changes, and as time goes on. */
export function useBoard(view: TaskView | null) {
  const [{ calendars, meetings }, setCalendar] = useState<CalendarView>({
    calendars: [],
    meetings: [],
  });
  const [now, setNow] = useState(() => new Date());

  const reloadCalendars = useCallback(async () => setCalendar(await fetchCalendars()), []);

  useEffect(() => {
    // If this fails once, the next attempt will do.
    const look = () => void reloadCalendars().catch(() => {});
    look();
    const timer = setInterval(() => {
      setNow(new Date());
      if (!document.hidden) look();
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  const board = useMemo((): Board | null => {
    if (!view) return null;
    const { tasks, workday, daysOff } = view;
    const situation = { workday, meetings, daysOff, now };
    const open = tasks.filter(({ doneAt }) => !doneAt);
    const plan = makePlan(open, situation);
    const late = lateTasks(plan, open, now);
    return { calendars, tasks, open, situation, today: localDay(now), plan, late };
  }, [view, calendars, meetings, now]);

  return { board, reloadCalendars };
}
