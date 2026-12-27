import ICAL from "ical.js";
import type { Meeting } from "../shared/calendar.ts";
import { addDays, localDay, minutesOf, toDate } from "../shared/days.ts";
import { UserError } from "./errors.ts";

const END_OF_DAY = 24 * 60;

type Time = InstanceType<typeof ICAL.Time>;
type Recur = InstanceType<typeof ICAL.Recur>;
type Component = InstanceType<typeof ICAL.Component>;

/** Days between two times of a series, for those that can have thousands of them */
const DAYS_APART: Record<string, number> = { DAILY: 1, WEEKLY: 7 };
const DAY_MS = 24 * 60 * 60_000;

/** Reads the meetings from the first to the last day out of a calendar in the iCal format. */
export function readMeetings(text: string, first: string, last: string): Meeting[] {
  let calendar: Component;
  try {
    calendar = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new UserError("calendar-invalid");
  }
  if (calendar.name !== "vcalendar") throw new UserError("calendar-invalid");

  // Google calls the main calendar of an account by its mail address.
  const owner = String(calendar.getFirstPropertyValue("x-wr-calname") ?? "").toLowerCase();
  const counts = (component: Component) =>
    component.getFirstPropertyValue("status") !== "CANCELLED" && !isDeclined(component, owner);

  const [series, changed] = split(calendar.getAllSubcomponents("vevent"));
  /** The times of a series that were moved or cancelled. They are events of their own */
  const replaced = Map.groupBy(changed, uidOf);

  const single = changed.filter(counts).flatMap((component) => {
    const { startDate, endDate } = new ICAL.Event(component, { exceptions: [] });
    return toMeetings(component, startDate, endDate, first, last);
  });
  const others = series.filter(counts).flatMap((component) => {
    // Without this, the library looks through all events for each of them.
    const event = new ICAL.Event(component, { exceptions: [] });
    if (!event.isRecurring()) {
      return toMeetings(component, event.startDate, event.endDate, first, last);
    }
    const left = new Set(
      (replaced.get(uidOf(component)) ?? []).map((each) => keyOf(recurrenceOf(each)!)),
    );
    const found: Meeting[] = [];
    const times = new ICAL.RecurExpansion({
      component,
      dtstart: laterStart(component, event.startDate, event.duration.toSeconds() * 1000, first),
    });
    for (let time = times.next(); time && dayOf(time) <= last; time = times.next()) {
      if (left.has(keyOf(time))) continue;
      const end = time.clone();
      end.addDuration(event.duration);
      found.push(...toMeetings(component, time, end, first, last));
    }
    return found;
  });
  return [...single, ...others].sort((a, b) => a.day.localeCompare(b.day) || a.from - b.from);
}

/**
 * A time of the series shortly before the first day, or its start. The library goes through all times
 * from the start on, which would take seconds for old series.
 */
function laterStart(component: Component, start: Time, durationMs: number, first: string): Time {
  const rules = component.getAllProperties("rrule").map((rule) => rule.getFirstValue()) as Recur[];
  const [rule] = rules;
  const step = rule && (DAYS_APART[rule.freq] ?? 0) * rule.interval;
  if (rules.length !== 1 || !step || rule.count) return start;
  const days = (toDate(first).getTime() - durationMs - start.toJSDate().getTime()) / DAY_MS;
  // The start always counts as one of the times, so it has to be before the first day.
  const steps = Math.floor(days / step) - 1;
  if (steps <= 0) return start;
  const later = start.clone();
  later.adjust(steps * step, 0, 0, 0);
  return later;
}

function split(events: Component[]): [Component[], Component[]] {
  const isChange = (event: Component) => recurrenceOf(event) !== null;
  return [events.filter((event) => !isChange(event)), events.filter(isChange)];
}

/** A meeting over several days becomes one for each of them. */
function toMeetings(
  component: Component,
  start: Time,
  end: Time,
  first: string,
  last: string,
): Meeting[] {
  if (dayOf(start) > last || dayOf(end) < first) return [];
  const title = String(component.getFirstPropertyValue("summary") ?? "");
  const busy = component.getFirstPropertyValue("transp") !== "TRANSPARENT";
  const allDay = start.isDate;
  const [from, to] = allDay ? [0, 0] : [start, end].map((time) => minutesOf(time.toJSDate()));
  const meetings: Meeting[] = [];
  for (let day = dayOf(start); day <= dayOf(end) && day <= last; day = addDays(day, 1)) {
    const meeting = {
      from: day === dayOf(start) ? from! : 0,
      to: day === dayOf(end) ? to! : END_OF_DAY,
    };
    if (day >= first && meeting.from < meeting.to) {
      meetings.push({ day, ...meeting, title, allDay, busy });
    }
  }
  return meetings;
}

function isDeclined(component: Component, owner: string): boolean {
  return component.getAllProperties("attendee").some((attendee) => {
    const address = String(attendee.getFirstValue()).toLowerCase();
    return attendee.getFirstParameter("partstat") === "DECLINED" && address === `mailto:${owner}`;
  });
}

function uidOf(component: Component): string {
  return String(component.getFirstPropertyValue("uid"));
}

function recurrenceOf(component: Component): Time | null {
  return component.getFirstPropertyValue("recurrence-id") as Time | null;
}

/** The same moment can be written in several time zones. */
function keyOf(time: Time): string {
  return time.isDate ? dayOf(time) : String(time.toUnixTime());
}

/** The day on this computer. A date without a time has no time zone. */
function dayOf(time: Time): string {
  if (!time.isDate) return localDay(time.toJSDate());
  const { year, month, day } = time;
  return localDay(new Date(year, month - 1, day, 12));
}
