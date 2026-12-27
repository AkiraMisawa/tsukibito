import { once } from "node:events";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { configPath } from "../server/config.ts";
import { readMeetings } from "../server/icalendar.ts";
import type { CalendarView } from "../shared/calendar.ts";
import { addDays, localDay, toTime } from "../shared/days.ts";
import { app, get, home, host, ORIGIN, post, restartWith } from "./harness.ts";

const SECRET = "private-0123456789";
const LATER_MS = 6 * 60_000;

/** The calendar that a server on this computer gives out */
let text: string;
let status: number;
let address: string;
let close: () => void;

beforeEach(async () => {
  // Meetings are shown at the time of the user's computer.
  vi.stubEnv("TZ", "Asia/Tokyo");
  status = 200;
  text = calendarOf(meetingOn(localDay(new Date()), "Weekly"));
  const server = createServer((_, response) => response.writeHead(status).end(text));
  await once(server.listen(0, "127.0.0.1"), "listening");
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${SECRET}/basic.ics`;
  close = () => server.close();
});
afterEach(() => close());

const NEW_YORK = `BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE`;

function calendarOf(...events: string[]): string {
  const wrapped = events.map((event) => `BEGIN:VEVENT\n${event.trim()}\nEND:VEVENT`);
  const head = "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:test\nX-WR-CALNAME:me@example.com";
  return [head, NEW_YORK, ...wrapped, "END:VCALENDAR", ""].join("\n").replaceAll("\n", "\r\n");
}

/** At 10 in Tokyo */
function meetingOn(day: string, title: string, more = ""): string {
  const date = day.replaceAll("-", "");
  return `UID:${title}\nDTSTART:${date}T010000Z\nDTEND:${date}T020000Z\nSUMMARY:${title}\n${more}`;
}

const addCalendar = (address: string) => post("/api/calendars", { name: "Work", address });
const problemOf = async (response: Response) => (await response.json()).error.code;

function read(first: string, last: string, ...events: string[]): string[] {
  return readMeetings(calendarOf(...events), first, last).map(
    ({ day, from, to, title, allDay, busy }) =>
      [
        day,
        allDay ? "all day" : `${toTime(from)}-${toTime(to)}`,
        title,
        ...(busy ? [] : ["free"]),
      ].join(" "),
  );
}

test("reads single and repeated meetings", { tags: ["TASK-13"] }, () => {
  const weekly = "UID:w\nDTSTART:20180101T010000Z\nDTEND:20180101T020000Z\nSUMMARY:Weekly";
  const found = read(
    "2027-01-11",
    "2027-01-26",
    `${weekly}\nRRULE:FREQ=WEEKLY;BYDAY=MO\nEXDATE:20270118T010000Z`,
    // The one of the 25th was moved to the next day.
    `UID:w\nRECURRENCE-ID:20270125T010000Z\nDTSTART:20270126T060000Z\nDTEND:20270126T070000Z\nSUMMARY:Weekly`,
    "UID:t\nDTSTART;VALUE=DATE:20270114\nDTEND;VALUE=DATE:20270116\nSUMMARY:Trip",
    "UID:n\nDTSTART:20270112T140000Z\nDTEND:20270112T160000Z\nSUMMARY:Release",
    meetingOn("2027-01-12", "Hold", "TRANSP:TRANSPARENT"),
    meetingOn("2027-01-12", "Cancelled", "STATUS:CANCELLED"),
    meetingOn("2027-01-12", "Declined", "ATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com"),
    meetingOn("2027-01-12", "Invited", "ATTENDEE;PARTSTAT=DECLINED:mailto:kim@example.com"),
    meetingOn("2027-01-10", "Before"),
    meetingOn("2027-01-27", "After"),
  );
  expect(found).toEqual([
    "2027-01-11 10:00-11:00 Weekly",
    "2027-01-12 10:00-11:00 Hold free",
    "2027-01-12 10:00-11:00 Invited",
    // It goes on past midnight.
    "2027-01-12 23:00-24:00 Release",
    "2027-01-13 00:00-01:00 Release",
    "2027-01-14 all day Trip",
    "2027-01-15 all day Trip",
    "2027-01-26 15:00-16:00 Weekly",
  ]);
});

test("follows the clock of another time zone", { tags: ["TASK-13"] }, () => {
  const zone = "TZID=America/New_York";
  const call = `UID:c\nDTSTART;${zone}:20270301T090000\nDTEND;${zone}:20270301T093000\nSUMMARY:Call`;
  // New York changes its clocks on 14 March 2027.
  expect(read("2027-03-01", "2027-03-20", `${call}\nRRULE:FREQ=WEEKLY;COUNT=3`)).toEqual([
    "2027-03-01 23:00-23:30 Call",
    "2027-03-08 23:00-23:30 Call",
    "2027-03-15 22:00-22:30 Call",
  ]);
});

test("adds, shows and removes calendars", { tags: ["TASK-13", "TASK-15"] }, async () => {
  expect((await addCalendar(address)).status).toBe(201);
  const view = await get<CalendarView>("/api/calendars");
  const today = localDay(new Date());
  expect(view).toMatchObject({
    calendars: [{ name: "Work", site: "127.0.0.1", problem: null }],
    meetings: [{ day: today, title: "Weekly" }],
  });
  // Nobody but this computer learns the address.
  expect(JSON.stringify(view)).not.toContain(SECRET);
  expect(readFileSync(configPath(home), "utf8")).not.toContain(SECRET);
  const folder = join(home, "calendars");
  if (process.platform !== "win32") {
    for (const file of readdirSync(folder))
      expect(statSync(join(folder, file)).mode & 0o77).toBe(0);
  }

  await restartWith({ words: [] });
  const [calendar] = (await get<CalendarView>("/api/calendars")).calendars;
  await app.request(`${ORIGIN}/api/calendars/${calendar!.id}`, { method: "DELETE" });
  expect(await get("/api/calendars")).toEqual({ calendars: [], meetings: [] });
  expect(readdirSync(folder)).toEqual(["calendars.json"]);
});

test("adds only what can be read", { tags: ["TASK-14", "TASK-15"] }, async () => {
  for (const wrong of ["basic.ics", "http://example.com/basic.ics", "file:///etc/hosts"]) {
    expect(await problemOf(await addCalendar(wrong))).toBe("calendar-address");
  }
  for (const other of ["<html></html>", "BEGIN:VCARD\r\nEND:VCARD\r\n"]) {
    text = other;
    expect(await problemOf(await addCalendar(address))).toBe("calendar-invalid");
  }
  status = 404;
  const missing = await (await addCalendar(address)).text();
  expect(missing).toContain("HTTP 404");
  expect(missing).not.toContain(SECRET);
  close();
  const unreachable = await (await addCalendar(address)).text();
  expect(unreachable).toContain("calendar-unreachable");
  expect(unreachable).not.toContain(SECRET);
  expect(await get("/api/calendars")).toEqual({ calendars: [], meetings: [] });
});

test("keeps the last meetings while a calendar can't be read", { tags: ["TASK-14"] }, async () => {
  await addCalendar(address);
  const soon = new Date(Date.now() + LATER_MS);
  const later = new Date(Date.now() + 2 * LATER_MS);
  // Late on a Sunday that is another week, in which the meetings of this one aren't shown any more.
  const day = localDay(later);
  text = calendarOf(meetingOn(day, "Weekly"), meetingOn(day, "Interview"));
  // It is read again only after some minutes.
  expect((await get<CalendarView>("/api/calendars")).meetings).toHaveLength(1);
  expect((await host.calendars.view(soon)).meetings).toHaveLength(2);

  status = 503;
  const broken = await host.calendars.view(later);
  expect(broken.calendars[0]!.problem).toEqual({
    code: "calendar-unreachable",
    detail: "HTTP 503",
  });
  expect(broken.meetings).toHaveLength(2);

  // The copy on the disk also serves after a restart, and on another day.
  await restartWith({ words: [] });
  const tomorrow = new Date(`${addDays(localDay(new Date()), 1)}T09:00:00`);
  const again = await host.calendars.view(tomorrow);
  expect(again.calendars[0]).toMatchObject({ problem: { code: "calendar-unreachable" } });
  expect(again.calendars[0]!.readAt).not.toBeNull();
  expect(existsSync(join(home, "calendars", `${again.calendars[0]!.id}.ics`))).toBe(true);
});
