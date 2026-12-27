import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Calendar, CalendarView, Meeting } from "../shared/calendar.ts";
import { addDays, localDay, mondayOf } from "../shared/days.ts";
import { DAYS_AHEAD } from "../shared/plan.ts";
import type { Problem } from "../shared/problems.ts";
import { toProblem, UserError } from "./errors.ts";
import { readIfExists, writeText } from "./files.ts";
import { readMeetings } from "./icalendar.ts";

const FRESH_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

export const calendarSchema = z.strictObject({
  name: z.string().trim().min(1),
  address: z.string().trim().min(1),
});

type Stored = { id: string; name: string; address: string };

/** What is known of a calendar. `text` is as it was read last */
type Known = {
  text: string | null;
  readAt: string | null;
  triedAt: number;
  problem: Problem | null;
  /** The meetings in `text`, and the day for which they were looked up */
  found?: { today: string; meetings: Meeting[] };
};

/**
 * Reads calendars in the iCal format, such as those of Google. Whoever knows the address of one can
 * read it, so the addresses are neither in the settings, which can be shared, nor sent to the UI.
 */
export class Calendars {
  readonly #directory: string;
  readonly #known = new Map<string, Known>();
  #calendars: Stored[];

  constructor(home: string) {
    this.#directory = join(home, "calendars");
    mkdirSync(this.#directory, { recursive: true });
    this.#calendars = JSON.parse(readIfExists(this.#listPath) ?? "[]");
  }

  /** Adds a calendar, but only if it can be read. */
  async add({ name, address }: z.infer<typeof calendarSchema>): Promise<void> {
    const url = parseAddress(address);
    const calendar = { id: randomUUID(), name, address: url.href };
    this.#keep(calendar.id, await download(url));
    this.#calendars.push(calendar);
    this.#save();
  }

  remove(id: string): void {
    this.#calendars = this.#calendars.filter((calendar) => calendar.id !== id);
    this.#save();
    this.#known.delete(id);
    rmSync(this.#copyPath(id), { force: true });
  }

  /** The meetings from this week on. Reads what is older than some minutes again. */
  async view(now = new Date()): Promise<CalendarView> {
    await Promise.all(this.#calendars.map((calendar) => this.#refresh(calendar, now)));
    const today = localDay(now);
    const calendars: Calendar[] = [];
    const meetings: Meeting[] = [];
    for (const { id, name, address } of this.#calendars) {
      const known = this.#get(id);
      if (known.text !== null && known.found?.today !== today) {
        known.found = { today, meetings: meetingsIn(known.text, today) };
      }
      const { readAt, problem } = known;
      calendars.push({ id, name, site: new URL(address).hostname, readAt, problem });
      meetings.push(...(known.found?.meetings ?? []));
    }
    return { calendars, meetings };
  }

  async #refresh({ id, address }: Stored, now: Date): Promise<void> {
    const known = this.#get(id);
    if (now.getTime() - known.triedAt < FRESH_MS) return;
    known.triedAt = now.getTime();
    try {
      const text = await download(new URL(address));
      // It may have been removed in the meantime.
      if (this.#known.has(id)) this.#keep(id, text, now);
    } catch (error) {
      known.problem = toProblem(error);
    }
  }

  #get(id: string): Known {
    let known = this.#known.get(id);
    if (!known) {
      const path = this.#copyPath(id);
      const text = readIfExists(path);
      const readAt = text === null ? null : statSync(path).mtime.toISOString();
      known = { text, readAt, triedAt: 0, problem: null };
      this.#known.set(id, known);
    }
    return known;
  }

  /** Keeps a copy, so that the plan is right without a connection, too. Refuses other formats. */
  #keep(id: string, text: string, now = new Date()): void {
    const today = localDay(now);
    const found = { today, meetings: meetingsIn(text, today) };
    writeText(this.#copyPath(id), text, true);
    const [readAt, triedAt] = [now.toISOString(), now.getTime()];
    this.#known.set(id, { text, readAt, triedAt, problem: null, found });
  }

  get #listPath(): string {
    return join(this.#directory, "calendars.json");
  }

  #copyPath(id: string): string {
    return join(this.#directory, `${id}.ics`);
  }

  #save(): void {
    writeText(this.#listPath, `${JSON.stringify(this.#calendars, null, 2)}\n`, true);
  }
}

function meetingsIn(text: string, today: string): Meeting[] {
  return readMeetings(text, mondayOf(today), addDays(today, DAYS_AHEAD));
}

function parseAddress(address: string): URL {
  // Some programs write it like this, so that a click opens the calendar.
  const url = URL.parse(address.replace(/^webcals?:/i, "https:"));
  const isSafe =
    url?.protocol === "https:" || (url?.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!url || !isSafe) throw new UserError("calendar-address");
  return url;
}

/** The reason of a failure doesn't name the address, because that is a secret. */
async function download(url: URL): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((error) => {
    const { code } = (error as Error & { cause?: { code?: string } }).cause ?? {};
    throw new UserError("calendar-unreachable", code ?? (error as Error).name);
  });
  if (!response.ok) throw new UserError("calendar-unreachable", `HTTP ${response.status}`);
  return response.text();
}
