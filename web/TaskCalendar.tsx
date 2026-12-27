import { useState, type CSSProperties, type DragEvent } from "react";
import type { Meeting } from "../shared/calendar.ts";
import { addDays, mondayOf, minutesOf, toMinutes, toTime, weekdayOf } from "../shared/days.ts";
import { DAYS_AHEAD, isWorkday, type Block } from "../shared/plan.ts";
import type { Task } from "../shared/tasks.ts";
import { CalendarSources } from "./CalendarSources.tsx";
import { settingsLink, tasksLink } from "./place.ts";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";
import type { TaskActions } from "./useTaskActions.tsx";

const HOUR = 60;
/** In relation to the text. The lines in the style sheet have the same distance */
const HOUR_HEIGHT = 4;
/** Slots that are shorter have room for one line only */
const TWO_LINES = 50;
const MAX_DUE = 3;
const LAST_WEEK = Math.floor(DAYS_AHEAD / 7) - 1;
/** Tells a task that is dragged from files and texts */
const TASK_TYPE = "application/x-tsukibito-task";

type Props = {
  board: Board;
  /** The id of the open task */
  current?: string;
  actions: Pick<TaskActions, "move" | "setDayOff">;
  onCalendarsChange: () => Promise<void>;
};

/** A week with the meetings, and the tasks in the time between them */
export function TaskCalendar({ board, current, actions, onCalendarsChange }: Props) {
  const { texts, fullDay } = useTaskTexts();
  const { today, open, situation } = board;
  const { workday, meetings } = situation;
  /** Counted from this week */
  const [week, setWeek] = useState(0);
  const monday = addDays(mondayOf(today), 7 * week);
  const all = Array.from({ length: 7 }, (_, count) => addDays(monday, count));
  const hasMore = (day: string) =>
    meetings.some((meeting) => meeting.day === day) || open.some(({ due }) => due === day);
  const days = all.filter((day) => workday.days.includes(weekdayOf(day)) || hasMore(day));

  const timed = meetings.filter(({ day, allDay }) => !allDay && days.includes(day));
  const first = Math.min(toMinutes(workday.start), ...timed.map(({ from }) => from));
  const last = Math.max(toMinutes(workday.end), ...timed.map(({ to }) => to));
  const morning = Math.floor(first / HOUR) * HOUR;
  const evening = Math.ceil(last / HOUR) * HOUR;
  const hours = Array.from(
    { length: (evening - morning) / HOUR },
    (_, index) => morning + index * HOUR,
  );

  return (
    <>
      <section className="calendar">
        <div className="day-title">
          <h2>{days.length > 0 && texts.week(fullDay(days[0]!), fullDay(days.at(-1)!))}</h2>
          <div className="choices">
            {week > 0 && (
              <button type="button" onClick={() => setWeek(0)}>
                {texts.thisWeek}
              </button>
            )}
            <button type="button" disabled={week === 0} onClick={() => setWeek(week - 1)}>
              {texts.earlier}
            </button>
            <button type="button" disabled={week === LAST_WEEK} onClick={() => setWeek(week + 1)}>
              {texts.later}
            </button>
          </div>
        </div>
        <div className="week" style={{ "--days": days.length } as CSSProperties}>
          <div className="axis" aria-hidden="true">
            {hours.map((minutes) => (
              <span key={minutes} style={{ top: toHeight(minutes - morning) }}>
                {toTime(minutes)}
              </span>
            ))}
          </div>
          {days.map((day) => (
            <DayColumn
              key={day}
              day={day}
              span={{ morning, evening }}
              board={board}
              current={current}
              actions={actions}
            />
          ))}
        </div>
        <div className="legend">
          {(["work", "meeting", "free"] as const).map((kind) => (
            <span key={kind}>
              <i className={kind} />
              {texts.legend[kind]}
            </span>
          ))}
        </div>
        <p className="small dim">
          {texts.calendarHint} <a href={settingsLink}>{texts.hours}</a>
        </p>
      </section>
      <CalendarSources calendars={board.calendars} onChange={onCalendarsChange} />
    </>
  );
}

type DayProps = Pick<Props, "board" | "current" | "actions"> & {
  day: string;
  /** What the column shows, in minutes since midnight */
  span: { morning: number; evening: number };
};

function DayColumn({ day, span: { morning, evening }, board, current, actions }: DayProps) {
  const { texts, today, nameDay, fullDay, nameDuration } = useTaskTexts();
  const { open, plan, late, situation } = board;
  const { workday, daysOff, now } = situation;
  const [isTarget, setTarget] = useState(false);
  const isPast = day < today;
  const isOff = daysOff.includes(day);
  const canWork = isWorkday(day, situation);
  const meetings = situation.meetings.filter((meeting) => meeting.day === day);
  const blocks = plan.days.find((each) => each.day === day)?.blocks ?? [];
  const used = blocks.reduce((sum, { from, to }) => sum + to - from, 0);
  const due = open.filter(
    (task) => task.due === day || (day === today && task.due! < day && task.due),
  );
  const pause: Slot = {
    from: toMinutes(workday.breakStart),
    to: toMinutes(workday.breakEnd),
    kind: "pause",
    title: texts.break,
  };
  const slots = inLanes([
    ...blocks.map((block): Slot => ({ ...block, kind: "work", title: block.task.title })),
    ...meetings
      .filter(({ allDay }) => !allDay)
      .map((meeting): Slot => ({ ...meeting, kind: meeting.busy ? "meeting" : "free" })),
  ]);
  const minutes = minutesOf(now);

  const drop = {
    onDragOver(event: DragEvent) {
      if (isPast || !event.dataTransfer.types.includes(TASK_TYPE)) return;
      event.preventDefault();
      setTarget(true);
    },
    onDragLeave: () => setTarget(false),
    onDrop(event: DragEvent) {
      setTarget(false);
      const task = open.find(({ id }) => id === event.dataTransfer.getData(TASK_TYPE));
      if (!task) return;
      event.preventDefault();
      void actions.move(task, day);
    },
  };
  const place = ({ from, to, lane = 0, lanes = 1 }: Slot) => ({
    top: toHeight(from - morning),
    height: `calc(${toHeight(to - from)} - 2px)`,
    left: `calc(${(100 * lane) / lanes}% + 3px)`,
    width: `calc(${100 / lanes}% - 6px)`,
  });

  const looks = ["day-column", isPast && "past", day === today && "today", !canWork && "off"];
  return (
    <section className={looks.filter(Boolean).join(" ")} aria-label={fullDay(day)}>
      <header>
        <h3>{day === today ? `${nameDay(day)}, ${fullDay(day)}` : fullDay(day)}</h3>
        {used > 0 && <small>{texts.work(nameDuration(used))}</small>}
        {!isPast && (canWork || isOff) && (
          <button
            type="button"
            className="plain"
            onClick={() => void actions.setDayOff(day, !isOff)}
          >
            {isOff ? texts.noDayOff : texts.dayOff}
          </button>
        )}
      </header>
      <ul className="deadlines" aria-label={texts.dueOn(fullDay(day))}>
        {isOff && <li>{texts.isOff}</li>}
        {meetings
          .filter(({ allDay }) => allDay)
          .map(({ title, busy }, index) => (
            <li key={index} className={busy ? "all-day busy" : "all-day"}>
              {title || texts.busy}
            </li>
          ))}
        {due.slice(0, MAX_DUE).map((task) => (
          <li key={task.id}>
            <a
              className={late.has(task) ? "alert" : undefined}
              title={task.title}
              href={tasksLink("calendar", task.id)}
            >
              {texts.dueMark(task.title)}
            </a>
          </li>
        ))}
        {due.length > MAX_DUE && <li className="dim">{texts.moreDue(due.length - MAX_DUE)}</li>}
      </ul>
      <div
        className={isTarget ? "hours target" : "hours"}
        style={{ height: toHeight(evening - morning) }}
        {...drop}
      >
        {canWork && pause.to > pause.from && (
          <div className="slot pause" style={place(pause)}>
            {pause.title}
          </div>
        )}
        {slots.map((slot) => {
          const { from, to, kind, title, task } = slot;
          const time = `${toTime(from)}–${toTime(to)}`;
          const content = (
            <>
              <b>{title || texts.busy}</b>
              <small>{time}</small>
            </>
          );
          const looks = [
            "slot",
            kind,
            to - from < TWO_LINES && "slim",
            task && late.has(task) && "late",
          ];
          const shared = {
            className: looks.filter(Boolean).join(" "),
            style: place(slot),
            title: `${title || texts.busy}\n${time}`,
          };
          if (!task) {
            return (
              <div key={`${from} ${title}`} {...shared}>
                {content}
              </div>
            );
          }
          return (
            <a
              key={`${from} ${task.id}`}
              {...shared}
              href={tasksLink("calendar", task.id)}
              aria-current={task.id === current ? "true" : undefined}
              draggable
              onDragStart={({ dataTransfer }) => {
                dataTransfer.clearData();
                dataTransfer.setData(TASK_TYPE, task.id);
                dataTransfer.effectAllowed = "move";
              }}
            >
              {content}
            </a>
          );
        })}
        {day === today && minutes >= morning && minutes < evening && (
          <i className="now" title={texts.now} style={{ top: toHeight(minutes - morning) }} />
        )}
      </div>
    </section>
  );
}

type Slot = Pick<Meeting, "from" | "to" | "title"> & {
  kind: "work" | "meeting" | "free" | "pause";
  task?: Task;
  /** Slots at the same time stand beside each other */
  lane?: number;
  lanes?: number;
} & Partial<Block>;

/** Puts slots that overlap beside each other. */
function inLanes(slots: Slot[]): Slot[] {
  const placed: Slot[] = [];
  /** Slots that overlap directly or through others, and when each of their lanes is free again */
  let group: Slot[] = [];
  let ends: number[] = [];
  const close = () => {
    placed.push(...group.map((slot) => ({ ...slot, lanes: ends.length })));
    [group, ends] = [[], []];
  };
  for (const slot of slots.toSorted((a, b) => a.from - b.from || b.to - a.to)) {
    if (ends.every((end) => end <= slot.from)) close();
    const free = ends.findIndex((end) => end <= slot.from);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = slot.to;
    group.push({ ...slot, lane });
  }
  close();
  return placed;
}

function toHeight(minutes: number): string {
  return `${(minutes * HOUR_HEIGHT) / HOUR}rem`;
}
