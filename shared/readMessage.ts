import type { Meeting } from "./calendar.ts";
import {
  addDays,
  localDay,
  minutesOf,
  mondayOf,
  toDate,
  toMinutes,
  toTime,
  weekdayOf,
} from "./days.ts";
import { languages } from "./locales/index.ts";
import { readingWords, type ReadingWords } from "./locales/reading.ts";

const MAX_TITLE = 60;
const FRIDAY = 5;
/** A date without a year is up to this many days ago, or else the next one that comes */
const PAST_DAYS = 60;
/** "At 3" means the afternoon */
const EARLIEST_HOUR = 7;
const PARTS_OF_DAY = {
  morning: [0, 12 * 60],
  noon: [11 * 60 + 30, 13 * 60 + 30],
  afternoon: [12 * 60, 24 * 60],
} as const;

/** What a message says about a task. Nothing in it is guessed. */
export type Reading = {
  title: string;
  asker: string;
  due: string | null;
  dueTime: string | null;
  /** The parts of the message that this comes from */
  marks: string[];
  /** Days that the message names without saying that something is due then */
  maybe: string[];
  /** The meeting in the calendar that the time comes from */
  meeting: string | null;
};

type Found = {
  text: string;
  index: number;
  day: string;
  time: string | null;
  /** Whether the words around it make it a deadline */
  isDue: boolean;
};

type Groups = Record<string, string | undefined>;
type DateKind = keyof ReadingWords["dates"];

/** Finds who asks for what until when, by rules and without a model. */
export function readMessage(text: string, now: Date, meetings: Meeting[] = []): Reading {
  const words = wordsFor(text);
  const { sender, subject, body } = splitHead(text.trim(), words);
  const found = findDates(body, words, now);
  const due = findDue(found, body, words);
  const rest = due?.isDue ? body.replace(due.text, words.edge && " ") : body;
  const asker = sender || findAsker(rest, words);
  const meeting = due && !due.time ? findMeeting(body, due, words, meetings) : null;
  return {
    title: subject || findTitle(rest, words),
    asker,
    due: due?.day ?? null,
    dueTime: meeting ? toTime(meeting.from) : (due?.time ?? null),
    marks: [asker, due?.text.trim() ?? ""].filter(Boolean),
    maybe: due ? [] : [...new Set(found.map(({ day }) => day))].sort(),
    meeting: meeting?.title ?? null,
  };
}

function wordsFor(text: string): ReadingWords {
  const all = languages.map((language) => readingWords[language]);
  return (
    all.find(({ script }) => script && new RegExp(script, "u").test(text)) ??
    all.find(({ script }) => !script)!
  );
}

/** Takes off what stands above a message that was copied from a chat, and above a mail. */
function splitHead(text: string, { mail }: ReadingWords) {
  const chat =
    /^\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\]\s*(\S[^\n]*)\n/.exec(text) ??
    /^(\S[^\n]{0,40})\n[^\n]{0,20}\d{1,2}:\d{2}(?: ?[AP]M)?[^\S\n]*\n/i.exec(text);
  if (chat) return { sender: chat[1]!.trim(), subject: "", body: text.slice(chat[0].length) };

  const line = (names: string) => new RegExp(`^(?:${names})[^\\S\\n]*[:：][^\\S\\n]*(.*)$`, "im");
  const from = line(mail.from).exec(text);
  if (!from) return { sender: "", subject: "", body: text };
  const subject = line(mail.subject).exec(text)?.[1] ?? "";
  const heads = new RegExp(line([mail.from, mail.subject, mail.others].join("|")), "gim");
  return {
    sender: from[1]!
      .replace(/[<(（[].*$/, "")
      .replace(/["']/g, "")
      .trim(),
    subject: shorten(subject.replace(/^(?:(?:re|fwd?)\s*[:：]\s*)+/i, "").trim()),
    body: text.replace(heads, "").trim(),
  };
}

function findDates(text: string, words: ReadingWords, now: Date): Found[] {
  const { edge, before, after, between, aside, time } = words;
  const today = localDay(now);
  // A regular expression can't have two groups of the same name.
  const early = time
    .replaceAll("(?<", "(?<early_")
    .replaceAll("(?<early_=", "(?<=")
    .replaceAll("(?<early_!", "(?<!");
  const all: Found[] = [];
  const search = (pattern: string, toDays: (groups: Groups) => string[]) => {
    const regex = new RegExp(`${edge}${pattern}(?<after>${after})?${edge}`, "giu");
    for (const match of text.matchAll(regex)) {
      const groups: Groups = match.groups!;
      const days = toDays(groups);
      const agrees =
        !groups.check ||
        days.some((day) => weekdayOf(day) === numberOf(groups.check!, words.weekdays));
      for (const day of days) {
        all.push({
          text: match[0],
          index: match.index,
          day,
          time: readTime(groups) ?? readTime(groups, "early_"),
          isDue: days.length === 1 && agrees && Boolean(groups.before ?? groups.after),
        });
      }
    }
  };

  for (const [kind, patterns] of Object.entries(words.dates) as [DateKind, string[]][]) {
    for (const pattern of patterns) {
      const lead = `(?<before>${before})?(?:${early}${between || " "})?`;
      const trail = `(?:\\s*(?:${aside || "(?!)"}))?(?:${between}${time})?`;
      search(`${lead}${pattern}${trail}`, (groups) => toDays(kind, groups, words, today));
    }
  }
  // Only a time means today, if it is a deadline that is still to come.
  search(`(?<before>${before})?${time}`, (groups) => {
    const at = readTime(groups);
    const isDue = groups.before ?? groups.after;
    return at && isDue && toMinutes(at) > minutesOf(now) ? [today] : [];
  });

  const longestFirst = all.toSorted((a, b) => b.text.length - a.text.length);
  const kept: Found[] = [];
  for (const each of longestFirst) {
    const end = each.index + each.text.length;
    const overlaps = kept.some(
      ({ index, text }) =>
        index < end &&
        each.index < index + text.length &&
        !(index === each.index && text === each.text),
    );
    if (!overlaps && each.day >= today) kept.push(each);
  }
  return kept.sort((a, b) => a.index - b.index);
}

/** The days that a match can mean. There are two if the order of the day and the month isn't clear. */
function toDays(kind: DateKind, groups: Groups, words: ReadingWords, today: string): string[] {
  const inWeek = (weeks: number, weekday = numberOf(groups.weekday ?? "", words.weekdays)) =>
    addDays(mondayOf(today), weeks * 7 + ((weekday + 6) % 7));
  switch (kind) {
    case "date": {
      const month = Number(groups.month) || numberOf(groups.month!, words.months) + 1;
      return dayOf(today, month, Number(groups.date), groups.year);
    }
    case "unclear": {
      const [one, other] = [Number(groups.one), Number(groups.other)];
      return [...dayOf(today, one, other), ...(one === other ? [] : dayOf(today, other, one))];
    }
    case "dayOfMonth":
      return nextDayOfMonth(today, Number(groups.date));
    case "today":
      return [today];
    case "tomorrow":
      return [addDays(today, 1)];
    case "dayAfterTomorrow":
      return [addDays(today, 2)];
    case "withinDays":
      return [addDays(today, Number(groups.count))];
    case "weekday": {
      const day = inWeek(0);
      return [day < today ? inWeek(1) : day];
    }
    case "weekdayThisWeek":
      return [inWeek(0)];
    case "weekdayNextWeek":
      return [inWeek(1)];
    case "weekdayInTwoWeeks":
      return [inWeek(2)];
    case "thisWeek":
      return [inWeek(0, FRIDAY)];
    case "nextWeek":
      return [inWeek(1, FRIDAY)];
    case "endOfMonth":
      return [lastWeekday(today, 1)];
    case "endOfNextMonth":
      return [lastWeekday(today, 2)];
  }
}

/** Nothing if there is no such day, such as February 30 */
function dayOf(today: string, month: number, date: number, year?: string): string[] {
  const thisYear = Number(today.slice(0, "yyyy".length));
  const write = (year: number) =>
    [year, ...[month, date].map((n) => String(n).padStart(2, "0"))].join("-");
  const exists = (day: string) => month <= 12 && date >= 1 && localDay(toDate(day)) === day;
  const candidates = year
    ? [write(Number(year))]
    : [thisYear - 1, thisYear, thisYear + 1].map(write);
  const earliest = year ? "" : addDays(today, -PAST_DAYS);
  return candidates.filter((day) => exists(day) && day >= earliest).slice(0, 1);
}

function nextDayOfMonth(today: string, date: number): string[] {
  const [year = 0, month = 0] = today.split("-").map(Number);
  // Not every month has 31 days.
  for (let ahead = 0; ahead < 3; ahead++) {
    const day = new Date(year, month - 1 + ahead, date, 12);
    if (day.getDate() === date && localDay(day) >= today) return [localDay(day)];
  }
  return [];
}

function lastWeekday(today: string, monthsAhead: number): string {
  const [year = 0, month = 0] = today.split("-").map(Number);
  let day = localDay(new Date(year, month - 1 + monthsAhead, 0, 12));
  while ([0, 6].includes(weekdayOf(day))) day = addDays(day, -1);
  return day;
}

function numberOf(name: string, names: string[]): number {
  return names.findIndex((each) => name.toLowerCase().startsWith(each));
}

function readTime(groups: Groups, prefix = ""): string | null {
  const read = (name: string) => groups[prefix + name];
  if (read("noon")) return "12:00";
  const written = read("hour") ?? read("clockHour");
  if (!written) return null;
  let hour = Number(written);
  if (read("pm") ? hour < 12 : !read("am") && hour > 0 && hour < EARLIEST_HOUR) hour += 12;
  if (read("am") && hour === 12) hour = 0;
  const minute = read("half") ? 30 : Number(read("minute") ?? read("clockMinute") ?? 0);
  return hour < 24 && minute < 60 ? toTime(hour * 60 + minute) : null;
}

/** The first deadline, or the date that "by then" points back to */
function findDue(found: Found[], text: string, { byThen }: ReadingWords): Found | undefined {
  const due = found.find(({ isDue }) => isDue);
  if (due) return due;
  const then = new RegExp(byThen, "iu").exec(text);
  const named = then && found.filter(({ index }) => index < then.index).at(-1);
  // The same words can mean two days.
  if (!named || found.filter(({ index }) => index === named.index).length > 1) return undefined;
  return named;
}

/** Finds the meeting of that day that the message means, if only one fits. */
function findMeeting(
  text: string,
  { day, index, text: phrase }: Found,
  { meeting, partsOfDay, of }: ReadingWords,
  meetings: Meeting[],
): Meeting | null {
  const onDay = meetings.filter((each) => each.day === day && !each.allDay);
  const lower = text.toLowerCase();
  const byName = onDay.filter(
    ({ title }) => title.length > 1 && lower.includes(title.toLowerCase()),
  );
  if (byName.length === 1) return byName[0]!;
  for (const [part, [from, to]] of Object.entries(PARTS_OF_DAY)) {
    const words = partsOfDay[part as keyof typeof partsOfDay];
    const named = new RegExp(
      `^\\s*(?:${of})?\\s*(?:${words})\\s*(?:${of})?\\s*(?:${meeting})`,
      "iu",
    );
    if (!named.test(text.slice(index + phrase.length))) continue;
    const then = onDay.filter((each) => each.from >= from && each.from < to);
    return then.length === 1 ? then[0]! : null;
  }
  return null;
}

function findAsker(text: string, { asker }: ReadingWords): string {
  for (const pattern of asker) {
    const name = new RegExp(pattern, "u").exec(text)?.groups?.name;
    if (name) return name;
  }
  return "";
}

/** The first sentence that isn't a greeting, without the due date */
function findTitle(text: string, { greeting, leftover }: ReadingWords): string {
  const needless = new RegExp(leftover, "giu");
  const isGreeting = new RegExp(greeting, "iu");
  const sentences = text
    .split(/[\n。！？!?]|\.(?=\s|$)/)
    .map((sentence) => sentence.replace(/\s+/g, " ").replace(needless, "").trim())
    .filter(Boolean);
  const title = sentences.find((sentence) => !isGreeting.test(sentence)) ?? sentences[0] ?? "";
  return shorten(title.slice(0, 1).toUpperCase() + title.slice(1));
}

function shorten(text: string): string {
  const letters = [...text];
  return letters.length > MAX_TITLE ? `${letters.slice(0, MAX_TITLE - 1).join("")}…` : text;
}
