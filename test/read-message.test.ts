import { describe, expect, test } from "vitest";
import type { Meeting } from "../shared/calendar.ts";
import { readMessage } from "../shared/readMessage.ts";
import { JAPANESE_MEETING, JAPANESE_REQUESTS } from "./multilingual.ts";

/** A Tuesday */
const NOW = new Date("2027-01-12T09:14:00");
const meeting = (day: string, from: number, title: string): Meeting => {
  return { day, from, to: from + 60, title, allDay: false, busy: true };
};
const MEETINGS = [
  meeting("2027-01-13", 10 * 60, "Weekly"),
  meeting("2027-01-13", 12 * 60 + 15, JAPANESE_MEETING),
  meeting("2027-01-14", 11 * 60, "Stock review"),
];
const read = (text: string) => readMessage(text, NOW, MEETINGS);

test("reads who asks for what until when", { tags: ["TASK-1"] }, () => {
  const mail =
    "From: Jane Doe <jane@example.com>\nTo: me@example.com\nSubject: RE: Pears\n\nPlease count them by Jan 15.";
  expect(read(mail)).toEqual({
    title: "Pears",
    asker: "Jane Doe",
    due: "2027-01-15",
    dueTime: null,
    marks: ["Jane Doe", "by Jan 15"],
    maybe: [],
    meeting: null,
  });
  expect(
    read("Hi, this is Kim. Could you send me the list by Thursday 3pm? Thanks!"),
  ).toMatchObject({
    title: "Send me the list",
    asker: "Kim",
    due: "2027-01-14",
    dueTime: "15:00",
  });
  // As Teams and other chats copy it
  expect(read("Sato\n 8:52 AM \nPlease check the shelves by tomorrow")).toMatchObject({
    title: "Check the shelves",
    asker: "Sato",
    due: "2027-01-13",
  });
  expect(read("Send Weber the numbers")).toMatchObject({ asker: "", due: null, maybe: [] });
  const long = read(`Count ${"apples and ".repeat(20)}pears`).title;
  expect(long).toHaveLength(60);
  expect(long).toMatch(/^Count apples.*…$/);
});

test.each([
  ["by tomorrow noon", "2027-01-13", "12:00"],
  ["due in 3 days", "2027-01-15", null],
  ["by the day after tomorrow", "2027-01-14", null],
  // The day of the message counts, and what has passed means the next week.
  ["by Tuesday", "2027-01-12", null],
  ["by Monday", "2027-01-18", null],
  ["by next Tuesday 3 p.m", "2027-01-19", "15:00"],
  ["by 5pm on Wednesday", "2027-01-13", "17:00"],
  ["by EOD Friday", "2027-01-15", null],
  ["Friday EOD", "2027-01-15", null],
  ["by the end of this week", "2027-01-15", null],
  ["by the end of next week", "2027-01-22", null],
  // The last working day: 31 January 2027 is a Sunday, 28 February too.
  ["by the end of the month", "2027-01-29", null],
  ["by the end of next month", "2027-02-26", null],
  ["by the 15th", "2027-01-15", null],
  ["by the 5th", "2027-02-05", null],
  ["by 3 March", "2027-03-03", null],
  ["by March 3rd, 2028", "2028-03-03", null],
  ["before 2027-02-01", "2027-02-01", null],
  ["due 13/1", "2027-01-13", null],
  ["by 17:30", "2027-01-12", "17:30"],
  ["by 12am tomorrow", "2027-01-13", "00:00"],
])("reads the due date %s", { tags: ["TASK-1"] }, (words, due, dueTime) => {
  expect(read(`Please count the pears ${words}`)).toMatchObject({
    title: "Count the pears",
    due,
    dueTime,
    marks: [words],
  });
});

test("does not guess a due date", { tags: ["TASK-2"] }, () => {
  // It is named, but not as a deadline.
  expect(read("Bob needs the list tomorrow")).toMatchObject({
    asker: "Bob",
    due: null,
    maybe: ["2027-01-13"],
    marks: ["Bob"],
  });
  // Either number can be the month.
  expect(read("Reply due 2/3")).toMatchObject({ due: null, maybe: ["2027-02-03", "2027-03-02"] });
  // There is no such day, and that time has passed.
  expect(read("Count by February 30")).toMatchObject({ due: null, maybe: [] });
  expect(read("Count by 8:30")).toMatchObject({ due: null, maybe: [] });
  expect(read("Prices until January 4 please")).toMatchObject({ due: null, maybe: [] });
});

test("finds the meeting that something is for", { tags: ["TASK-3"] }, () => {
  const named = "It comes up in the stock review on Thursday, I need it before that.";
  expect(read(named)).toMatchObject({
    due: "2027-01-14",
    dueTime: "11:00",
    meeting: "Stock review",
  });
  const byTime = "It comes up in tomorrow's morning meeting, send it by then";
  expect(read(byTime)).toMatchObject({ due: "2027-01-13", dueTime: "10:00", meeting: "Weekly" });
  // It can be any of that day, so only the day is known.
  const unknown = "It comes up in tomorrow's call, send it by then";
  expect(read(unknown)).toMatchObject({ due: "2027-01-13", dueTime: null, meeting: null });
});

describe("in Japanese", () => {
  test.each(JAPANESE_REQUESTS)(
    "reads $name",
    { tags: ["TASK-1", "TASK-2", "TASK-3"] },
    (request) => {
      expect(read(request.text)).toMatchObject(request.reading);
    },
  );
});
