import type { Problem } from "./problems.ts";

/** What a calendar says about one day. A meeting over several days is one for each of them */
export type Meeting = {
  day: string;
  /** Minutes since midnight */
  from: number;
  to: number;
  title: string;
  allDay: boolean;
  /** Whether the user can't work at that time */
  busy: boolean;
};

/** A calendar that the user has added. Its address is a secret, so only the server knows it */
export type Calendar = {
  id: string;
  name: string;
  /** The web site that it comes from */
  site: string;
  /** When it was read last (ISO 8601), or null if it never was */
  readAt: string | null;
  /** Why it couldn't be read. The meetings are those of the last time then */
  problem: Problem | null;
};

export type CalendarView = { calendars: Calendar[]; meetings: Meeting[] };
