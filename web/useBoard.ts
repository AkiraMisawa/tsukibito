import { useCallback, useEffect, useMemo, useState } from "react";
import { weekToTell } from "../shared/brief.ts";
import type { CalendarView } from "../shared/calendar.ts";
import type { ChatSummary } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import { lateTasks, makePlan, type Plan, type Situation } from "../shared/plan.ts";
import type { Task, TaskMode, TaskView } from "../shared/tasks.ts";
import { sumUp, type LastWeek } from "../shared/week.ts";
import { fetchCalendars, fetchWeek } from "./api.ts";

/** The server reads a calendar again only if that was some minutes ago. */
const REFRESH_INTERVAL_MS = 60_000;

/** The tasks, and what the plan makes of them now */
export type Board = Pick<CalendarView, "calendars"> & {
  /** Whether the calendars have been read */
  hasMeetings: boolean;
  tasks: Task[];
  open: Task[];
  situation: Situation;
  today: string;
  plan: Plan;
  /** The tasks that the plan ends too late */
  late: Set<Task>;
  /** The requests to the experts who do tasks */
  requests: Map<Task, ChatSummary>;
  modes: Record<string, TaskMode>;
  /** What tsukibito tells at the beginning of a day, and when the app says so */
  brief: TaskView["brief"];
  /** On the first working day of a week, what came of the one before */
  lastWeek: LastWeek | null;
};

/** Makes the plan again when a task or a meeting changes, and as time goes on. */
export function useBoard(view: TaskView | null, chats: ChatSummary[]) {
  const [calendar, setCalendar] = useState<CalendarView>();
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

  const told = view?.brief.parts.includes("week")
    ? weekToTell({ workday: view.workday, daysOff: view.daysOff, meetings: calendar?.meetings ?? [], now })
    : null;
  const [lastWeek, setLastWeek] = useState<LastWeek | null>(null);
  useEffect(() => {
    if (!told) return setLastWeek(null);
    let isWanted = true;
    // If this fails, the brief does without it.
    const update = (next: LastWeek | null) =>
      isWanted && setLastWeek((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    fetchWeek(told).then((week) => update(sumUp(week)), () => {});
    return () => {
      isWanted = false;
    };
  }, [told, chats, view?.tasks]);

  const board = useMemo((): Board | null => {
    if (!view) return null;
    const { tasks, workday, daysOff, modes, brief } = view;
    const { calendars, meetings } = calendar ?? { calendars: [], meetings: [] };
    const situation = { workday, meetings, daysOff, now };
    const open = tasks.filter(({ doneAt }) => !doneAt);
    const plan = makePlan(open, situation);
    const late = lateTasks(plan, open, now);
    const requests = new Map(
      tasks.flatMap((task) => {
        const chat = task.help && chats.find(({ id }) => id === task.help!.request);
        return chat?.request ? [[task, chat] as const] : [];
      }),
    );
    const today = localDay(now);
    return { calendars, tasks, open, situation, today, plan, late, requests, modes, brief, lastWeek, hasMeetings: !!calendar };
  }, [view, chats, calendar, now, lastWeek]);

  return { board, reloadCalendars };
}
