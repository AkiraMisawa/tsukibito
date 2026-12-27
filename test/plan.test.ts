import { expect, test } from "vitest";
import type { Meeting } from "../shared/calendar.ts";
import { addDays, toMinutes, toTime } from "../shared/days.ts";
import { lateTasks, makePlan, type Plan, type Situation, type Workday } from "../shared/plan.ts";
import type { Task } from "../shared/tasks.ts";

// Monday, 11 January 2027
const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = [0, 1, 2, 3, 4].map((count) =>
  addDays("2027-01-11", count),
) as [string, string, string, string, string];

/** Seven hours: 9 to 12 and 13 to 17 */
const WORKDAY: Workday = {
  start: "09:00",
  end: "17:00",
  breakStart: "12:00",
  breakEnd: "13:00",
  days: [1, 2, 3, 4, 5],
  buffer: 0,
};

const situation = (more: Partial<Situation> = {}): Situation => ({
  workday: WORKDAY,
  meetings: [],
  daysOff: [],
  now: at(MONDAY, "08:00"),
  ...more,
});

function at(day: string, time: string): Date {
  return new Date(`${day}T${time}:00`);
}

function task(title: string, hours: number, more: Partial<Task> = {}): Task {
  const nothing = { asker: "", due: null, dueTime: null, start: null, day: null, project: null };
  const minutes = hours * 60;
  return {
    id: title,
    title,
    minutes,
    ...nothing,
    source: "",
    createdAt: "",
    doneAt: null,
    ...more,
  };
}

function meeting(day: string, from: string, to: string, more: Partial<Meeting> = {}): Meeting {
  const times = { from: toMinutes(from), to: toMinutes(to) };
  return { day, ...times, title: "Meeting", allDay: false, busy: true, ...more };
}

/** For example "2027-01-11 09:00-10:00 Report" */
const write = ({ days }: Plan) =>
  days.flatMap(({ day, blocks }) =>
    blocks.map(({ task, from, to }) => `${day} ${toTime(from)}-${toTime(to)} ${task.title}`),
  );

test(
  "fills the time between meetings, those that are due first at first",
  { tags: ["TASK-5"] },
  () => {
    const tasks = [
      task("Tidy up", 1),
      task("Report", 2, { due: TUESDAY }),
      task("Call back", 1, { due: MONDAY, dueTime: "12:00" }),
      task("Answer", 0.5, { due: MONDAY, dueTime: "09:30" }),
      task("Finished", 5, { due: MONDAY, doneAt: "2027-01-11T00:00:00Z" }),
    ];
    const meetings = [
      meeting(MONDAY, "10:00", "11:00"),
      // Two at the same time, one of which is longer
      meeting(MONDAY, "13:00", "16:00"),
      meeting(MONDAY, "14:00", "15:00"),
      meeting(MONDAY, "11:00", "11:30", { busy: false }),
    ];
    const plan = makePlan(tasks, situation({ meetings }));
    expect(write(plan)).toEqual([
      `${MONDAY} 09:00-09:30 Answer`,
      `${MONDAY} 09:30-10:00 Call back`,
      `${MONDAY} 11:00-11:30 Call back`,
      `${MONDAY} 11:30-12:00 Report`,
      `${MONDAY} 16:00-17:00 Report`,
      `${TUESDAY} 09:00-09:30 Report`,
      `${TUESDAY} 09:30-10:30 Tidy up`,
    ]);
    expect(plan.shortage).toBeNull();
    expect(lateTasks(plan, tasks, at(MONDAY, "08:00")).size).toBe(0);
  },
);

test("what was not done moves on", { tags: ["TASK-5"] }, () => {
  const tasks = [task("Report", 2, { due: TUESDAY }), task("Letter", 1, { day: MONDAY })];
  // In the middle of the day, only the rest of it counts, in steps of five minutes.
  expect(write(makePlan(tasks, situation({ now: at(MONDAY, "15:58") })))).toEqual([
    `${MONDAY} 16:00-17:00 Letter`,
    `${TUESDAY} 09:00-11:00 Report`,
  ]);
  // The chosen day has passed, so it is up today. What is overdue comes first.
  const next = makePlan(tasks, situation({ now: at(WEDNESDAY, "08:00") }));
  expect(write(next)).toEqual([
    `${WEDNESDAY} 09:00-10:00 Letter`,
    `${WEDNESDAY} 10:00-12:00 Report`,
  ]);
  expect(next.shortage).toBeNull();
});

test("leaves out short pieces unless a deadline needs them", { tags: ["TASK-5"] }, () => {
  const meetings = [meeting(MONDAY, "09:20", "12:00")];
  const report = (due: string | null) => task("Report", 4.25, { due });
  expect(write(makePlan([report(null)], situation({ meetings })))).toEqual([
    `${MONDAY} 13:00-17:00 Report`,
    `${TUESDAY} 09:00-09:15 Report`,
  ]);
  const tight = makePlan([report(MONDAY)], situation({ meetings }));
  expect(write(tight)).toEqual([`${MONDAY} 09:00-09:20 Report`, `${MONDAY} 13:00-16:55 Report`]);
  expect(tight.shortage).toBeNull();
});

test("keeps to the working hours and leaves time free", { tags: ["TASK-6"] }, () => {
  const workday = { ...WORKDAY, buffer: 120, days: [1, 3, 5] };
  const meetings = [meeting(WEDNESDAY, "00:00", "24:00", { allDay: true })];
  const long = [task("Move", 8)];
  const plan = makePlan(long, situation({ workday, meetings }));
  // Tuesday isn't a working day, and Wednesday is taken as a whole.
  expect(plan.days.map(({ day, room }) => [day, room])).toEqual([
    [MONDAY, 300],
    [FRIDAY, 300],
  ]);
  const off = makePlan(long, situation({ workday, meetings, daysOff: [MONDAY] }));
  expect(off.days.map(({ day }) => day)).toEqual([FRIDAY, addDays(MONDAY, 7)]);
  // Of the free time, less is left when half of the day is over.
  const later = makePlan(long, situation({ workday, now: at(MONDAY, "13:30") }));
  expect(later.days[0]).toMatchObject({ day: MONDAY, room: 150 });
  // Without any working day, the plan is empty instead of endless.
  const never = situation({ workday: { ...WORKDAY, days: [] } });
  expect(makePlan([task("Move", 8, { due: FRIDAY })], never)).toMatchObject({
    days: [],
    shortage: { due: FRIDAY, minutes: 480 },
  });
});

test("keeps to the days that the user has chosen", { tags: ["TASK-7", "TASK-8"] }, () => {
  const tasks = [
    task("Report", 5, { due: TUESDAY }),
    task("Letter", 7, { day: TUESDAY }),
    task("Limits", 1, { start: THURSDAY, due: FRIDAY }),
  ];
  const plan = makePlan(tasks.slice(1), situation());
  expect(write(plan)).toEqual([
    `${TUESDAY} 09:00-12:00 Letter`,
    `${TUESDAY} 13:00-17:00 Letter`,
    `${THURSDAY} 09:00-10:00 Limits`,
  ]);
  expect(makePlan(tasks, situation()).shortage).toBeNull();

  // From Tuesday on, there is time for one of them only until the evening.
  const late = makePlan(tasks, situation({ now: at(TUESDAY, "08:00") }));
  expect(late.shortage).toEqual({ due: TUESDAY, dueTime: null, minutes: 300, byChoice: true });
  const [report, letter] = tasks;
  const without = [report!, { ...letter!, day: null }];
  expect(makePlan(without, situation({ now: at(TUESDAY, "08:00") })).shortage).toBeNull();
});

test("says how much time is missing until when", { tags: ["TASK-8"] }, () => {
  const tasks = [
    task("Call back", 1, { due: MONDAY, dueTime: "10:00" }),
    task("Report", 6, { due: MONDAY }),
    task("Slides", 9, { due: TUESDAY, dueTime: "12:00" }),
    task("Letter", 1, { due: FRIDAY }),
  ];
  const plan = makePlan(tasks, situation());
  // Until Tuesday noon there are ten hours for sixteen hours of work.
  expect(plan.shortage).toEqual({ due: TUESDAY, dueTime: "12:00", minutes: 360, byChoice: false });
  const late = lateTasks(plan, tasks, at(MONDAY, "08:00"));
  expect([...late].map(({ title }) => title)).toEqual(["Slides"]);
});

test("time is missing only if no order works", { tags: ["TASK-8"] }, () => {
  // The same numbers in every run
  let seed = 7;
  const pick = (count: number) => (seed = (seed * 48_271) % 2_147_483_647) % count;
  const orders = <T>(list: T[]): T[][] =>
    list.length < 2
      ? [list]
      : list.flatMap((first, at) => orders(list.toSpliced(at, 1)).map((rest) => [first, ...rest]));
  const days = [MONDAY, TUESDAY, WEDNESDAY];
  /** Working time until the end of a day, in minutes */
  const until = (day: string) => (days.indexOf(day) + 1) * 420;

  let short = 0;
  for (let round = 0; round < 200; round++) {
    const tasks = Array.from({ length: 4 }, (_, index) =>
      task(`Task ${index}`, 1 + pick(8), { due: days[pick(3)]! }),
    );
    const works = orders(tasks).some((order) => {
      let minutes = 0;
      return order.every((task) => (minutes += task.minutes) <= until(task.due!));
    });
    const plan = makePlan(tasks, situation());
    expect(plan.shortage === null).toBe(works);
    expect(lateTasks(plan, tasks, at(MONDAY, "08:00")).size === 0).toBe(works);
    if (!works) short++;
  }
  // Both cases have to come up, or this shows nothing.
  expect(short).toBeGreaterThan(20);
  expect(short).toBeLessThan(180);
});
