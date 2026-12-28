import { expect, test } from "vitest";
import type { Message } from "../shared/chat.ts";
import { gistOf } from "../server/gist.ts";
import { formatAge } from "../web/dates.ts";
import { JAPANESE_ANSWER } from "./multilingual.ts";

const say = (text: string, role: Message["role"] = "assistant"): Message => ({ id: text, role, text });
const gist = (text: string) => gistOf([say("Count", "user"), say(text)]);

test("one line says what an expert has written last", { tags: ["PROJ-25"] }, () => {
  expect(gist("## The count\n\nIt is 16.")).toBe("The count");
  expect(gist("- See [the **table**](count.csv) in `out`")).toBe("See the table in out");
  expect(gist("```\nWhy?\n```\n| Shelf |\n|---|\nBoth are full")).toBe("Both are full");
  expect(gist("```\nWithout an end?")).toBeUndefined();
  expect(gist("x".repeat(900))).toHaveLength(201);

  // What it asks matters more than how it begins.
  expect(gist("Done so far.\n\nThey hold 2.5 t. **Shall I move v1.2, too?** It is old.")).toBe("Shall I move v1.2, too?");
  expect(gist("I have read https://a.invalid/?q=1 today")).toBe("I have read https://a.invalid/?q=1 today");
  expect(gist(JAPANESE_ANSWER.text)).toBe(JAPANESE_ANSWER.question);
});

test("a line about an earlier message is out of date", { tags: ["PROJ-25"] }, () => {
  const before = [say("Count", "user"), say("It is 16")];
  expect(gistOf([...before, say("Again", "user")])).toBeUndefined();
  expect(gistOf([...before, say("", "resume"), say("I look at the shelves."), say(" ")])).toBe("I look at the shelves.");
});

test("the list says how long ago something was", { tags: ["PROJ-25"] }, () => {
  const now = Date.parse("2027-01-12T09:14:00Z");
  const age = (time: string) => formatAge(time, now, "en");
  // The clocks of two computers can differ a little.
  expect(age("2027-01-12T09:14:20Z")).toBe("now");
  expect(age("2027-01-12T09:13:10Z")).toBe("now");
  expect(age("2027-01-12T09:06:50Z")).toBe("7 min. ago");
  expect(age("2027-01-12T06:20:00Z")).toBe("2 hr. ago");
  expect(age("2027-01-11T08:00:00Z")).toBe("yesterday");
  expect(age("2027-01-06T08:00:00Z")).toBe("6 days ago");
  expect(age("2026-12-01T12:00:00Z")).toMatch(/^12\/01/);
});
