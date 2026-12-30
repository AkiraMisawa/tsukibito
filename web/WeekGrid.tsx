import { useMemo } from "react";
import { addDays, weekdayOf } from "../shared/days.ts";
import type { WeekRun, WeekRuns } from "../shared/week.ts";
import { Grid, type Column } from "./Grid.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { chatLink } from "./place.ts";
import { Mark, StateMark } from "./State.tsx";
import { describeStart, weekdayNames } from "./triggerTexts.ts";
import { dayOf } from "./weekTexts.ts";

const MAX_ROWS = 12;
/** What matters most comes first, where there are several runs on a day */
const STATES: WeekRun["state"][] = ["stopped", "waiting", "working", "done"];
const WORKDAYS = 5;

type Props = { monday: string; automatic: WeekRuns[] };

/** Automatic work by the days of a week. The weekend is there only if something ran on it. */
export default function WeekGrid({ monday, automatic }: Props) {
  const allTexts = useTexts();
  const language = useLanguage();
  const people = usePeople();

  const columns = useMemo((): Column<WeekRuns>[] => {
    const { week: texts, states } = allTexts;
    const days = Array.from({ length: 7 }, (_, count) => addDays(monday, count)).filter((day, index) => {
      return index < WORKDAYS || automatic.some(({ runs }) => runs.some(({ at }) => dayOf(at) === day));
    });
    const nameState = (state: WeekRun["state"]) => (state === "stopped" ? texts.stopped : states[state]);
    return [
      { name: "title", header: texts.work, value: ({ title }) => title, least: 12, share: 1 },
      { name: "expert", header: allTexts.requests.columns.expert, value: ({ expert }) => people(expert).name, least: 9, from: 62 },
      { name: "when", header: texts.when, value: ({ when }) => when && describeStart({ when }, allTexts, language), least: 11, share: 0.5, from: 48 },
      ...days.map((day): Column<WeekRuns> => {
        const runsOn = ({ runs }: WeekRuns) => runs.filter(({ at }) => dayOf(at) === day);
        const worstOf = (runs: WeekRun[]) => runs.toSorted((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state))[0];
        return {
          name: day,
          header: weekdayNames(language)[weekdayOf(day)]!,
          value(row) {
            const runs = runsOn(row);
            const worst = worstOf(runs);
            return worst && `${nameState(worst.state)}${runs.length > 1 ? ` (${runs.length})` : ""}`;
          },
          render(row) {
            const runs = runsOn(row);
            const worst = worstOf(runs);
            if (!worst) return null;
            const { state, chatId } = worst;
            const mark = state === "stopped" ? <Mark look="failed" label={nameState(state)} /> : <StateMark state={state} />;
            const shown = <>{mark}{runs.length > 1 && runs.length}</>;
            // The grid leaves clicks on elements of this class alone.
            return chatId ? <a className="run ex-interactive" tabIndex={-1} href={chatLink(chatId)}>{shown}</a> : <span className="run">{shown}</span>;
          },
          sign: true,
          least: 3.6,
        };
      }),
    ];
  }, [allTexts, language, people, monday, automatic]);

  return <Grid label={allTexts.week.automatic} rows={automatic} columns={columns} maxRows={MAX_ROWS} />;
}
