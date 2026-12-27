import { useState } from "react";
import type { Calendar } from "../shared/calendar.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { addCalendar, removeCalendar, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";

type Props = { calendars: Calendar[]; onChange: () => Promise<void> };

/** Where the meetings come from */
export function CalendarSources({ calendars, onChange }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.tasks;
  const language = useLanguage();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  /** Returns whether it worked. */
  async function run(work: () => Promise<void>): Promise<boolean> {
    setProblem(null);
    try {
      await work();
      await onChange();
      return true;
    } catch (error) {
      setProblem(toProblem(error));
      return false;
    }
  }

  async function add() {
    setReading(true);
    if (await run(() => addCalendar(name.trim() || texts.calendarNamePlaceholder, address))) {
      setName("");
      setAddress("");
    }
    setReading(false);
  }

  return (
    <section className="calendar-sources" aria-label={texts.calendars}>
      <h2>{texts.calendars}</h2>
      {calendars.length === 0 && <p className="small dim">{texts.noCalendars}</p>}
      <ul>
        {calendars.map(({ id, name, site, readAt, problem }) => (
          <li key={id}>
            <span>
              <b>{name}</b>
              <small>
                {readAt ? texts.readFrom(site, formatMoment(readAt, language)) : texts.neverRead}
              </small>
              {problem && <small className="alert">{explain(allTexts, problem)}</small>}
            </span>
            <button
              type="button"
              className="plain"
              onClick={() => void run(() => removeCalendar(id))}
            >
              {texts.removeCalendar(name)}
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <label>
          <small>{texts.calendarName}</small>
          <input
            type="text"
            placeholder={texts.calendarNamePlaceholder}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
        </label>
        <label className="wide-field">
          <small>{texts.calendarAddress}</small>
          <input
            type="text"
            required
            autoComplete="off"
            spellCheck={false}
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            value={address}
            onChange={({ target }) => setAddress(target.value)}
          />
        </label>
        <button type="submit" disabled={reading}>
          {reading ? texts.reading : texts.addCalendar}
        </button>
      </form>
      {problem && (
        <p className="alert small" role="alert">
          {explain(allTexts, problem)}
        </p>
      )}
      <p className="small dim">{texts.calendarHelp}</p>
    </section>
  );
}
