import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";
import { threadsOf } from "../shared/chatState.ts";
import { addDays, mondayOf } from "../shared/days.ts";
import { explain } from "../shared/problems.ts";
import type { ProjectFile } from "../shared/projects.ts";
import { countWeek, type Week, type WeekRuns } from "../shared/week.ts";
import { fetchProjectFiles, fetchWeek } from "./api.ts";
import { useGo } from "./beside.ts";
import { copy, copyShown } from "./copying.ts";
import { useLanguage, useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import { chatLink, weekLink } from "./place.ts";
import { FailedMark } from "./State.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { Overview } from "./useOverview.ts";
import { EndedList, LeftList } from "./WeekItems.tsx";
import { dayOf, describeCount, nameWeekday, reportText, writeReport, type Report } from "./weekTexts.ts";

const WeekGrid = lazy(() => import("./WeekGrid.tsx"));
const GROUPINGS = ["day", "project"] as const;

type Props = {
  /** A day of the week to show. This week without it */
  day?: string;
  overview: Overview;
  onError: (error: unknown) => void;
};

/** What has ended in a week, what is left of it, and what ran by itself */
export function WeekPage({ day, overview, onError }: Props) {
  const { chats, projects } = overview;
  const allTexts = useTexts();
  const texts = allTexts.week;
  const go = useGo();
  const language = useLanguage();
  const { texts: taskTexts, today, fullDay } = useTaskTexts();
  const thisWeek = mondayOf(today);
  const wanted = mondayOf(day ?? today);
  const monday = wanted > thisWeek ? thisWeek : wanted;
  const { week, files } = useWeek(monday, overview, onError);
  const [chosen, setChosen] = useState("");
  const [grouping, setGrouping] = useState<(typeof GROUPINGS)[number]>("day");
  const threads = useMemo(() => new Map(threadsOf(chats).map((thread) => [thread.id, thread])), [chats]);

  const all = week ? [...week.ended, ...week.left, ...week.automatic] : [];
  const listed = projects.filter(({ id }) => id === chosen || all.some(({ project }) => project === id));
  const shown = useMemo(() => {
    const isWanted = ({ project }: { project?: string }) => !chosen || project === chosen;
    return week && {
      ...week,
      ended: week.ended.filter(isWanted),
      left: week.left.filter(isWanted),
      automatic: week.automatic.filter(isWanted),
    };
  }, [week, chosen]);
  const known = { threads, projects, files };
  const age = monday === thisWeek ? taskTexts.thisWeek : monday === addDays(thisWeek, -7) ? texts.lastWeek : "";
  const move = (weeks: number) => {
    const next = addDays(monday, 7 * weeks);
    go(weekLink(next === thisWeek ? undefined : next));
  };
  const name = taskTexts.week(fullDay(monday), fullDay(addDays(monday, 6)));

  /** For which week and project the user has copied the report */
  const [copied, setCopied] = useState<string | null>(null);
  const place = `${monday} ${chosen}`;
  const box = useRef<HTMLDivElement>(null);
  const title = [name, projects.find(({ id }) => id === chosen)?.name].filter(Boolean).join(" · ");
  const report = shown ? writeReport(shown, language, allTexts) : [];
  function copyReport() {
    flushSync(() => setCopied(place));
    try {
      copy(copyShown(box.current!, reportText(title, report)));
    } catch (error) {
      setCopied(null);
      onError(error);
    }
  }

  return (
    <PageMain>
      <div className="column week-page">
        <div className="day-title">
          <h2>
            {name} {age && <small className="dim">{age}</small>}
          </h2>
          <div className="choices">
            <button type="button" onClick={() => move(-1)}>
              {taskTexts.earlier}
            </button>
            <button type="button" disabled={monday === thisWeek} onClick={() => move(1)}>
              {taskTexts.later}
            </button>
            {listed.length > 0 && (
              <select aria-label={texts.project} value={chosen} onChange={({ target }) => setChosen(target.value)}>
                <option value="">{texts.everyProject}</option>
                {listed.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" disabled={!shown} onClick={copyReport}>
              {texts.copy}
            </button>
          </div>
        </div>
        {shown && (
          <>
            {copied === place && <Copied title={title} report={report} ref={box} onClose={() => setCopied(null)} />}
            <p>{describeCount(countWeek(shown), shown.isCurrent, allTexts)}</p>
            <section aria-labelledby="week-left">
              <h2 id="week-left">
                {shown.isCurrent ? texts.left : texts.leftThen} <span className="dim">{shown.left.length}</span>
              </h2>
              {shown.left.length > 0 ? (
                <LeftList {...known} items={shown.left} isCurrent={shown.isCurrent} />
              ) : (
                <p className="dim">{texts.nothingLeft}</p>
              )}
            </section>
            {shown.automatic.length > 0 && (
              <section aria-labelledby="week-automatic">
                <h2 id="week-automatic">
                  {texts.automatic} <span className="dim">{countWeek(shown).runs}</span>
                </h2>
                <Suspense>
                  <WeekGrid monday={monday} automatic={shown.automatic} />
                </Suspense>
                <Stopped automatic={shown.automatic} />
              </section>
            )}
            <section aria-labelledby="week-ended">
              <div className="day-title">
                <h2 id="week-ended">
                  {texts.ended} <span className="dim">{shown.ended.length}</span>
                </h2>
                {!chosen && shown.ended.some(({ project }) => project) && (
                  <div className="tabs" role="group" aria-label={texts.groupBy}>
                    {GROUPINGS.map((each) => (
                      <button key={each} type="button" aria-pressed={grouping === each} onClick={() => setGrouping(each)}>
                        {texts.groups[each]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {shown.ended.length > 0 ? (
                <EndedList {...known} items={shown.ended} by={chosen ? "day" : grouping} />
              ) : (
                <p className="dim">{texts.nothingEnded}</p>
              )}
            </section>
          </>
        )}
      </div>
    </PageMain>
  );
}

/** A week, with what its projects keep. It is looked up again whenever something has changed. */
function useWeek(monday: string, { chats, tasks, triggers }: Overview, onError: Props["onError"]) {
  const [week, setWeek] = useState<Week | null>(null);
  const [files, setFiles] = useState<Map<string, ProjectFile[]>>(new Map());

  useEffect(() => {
    let isWanted = true;
    const update = (next: Week) =>
      isWanted && setWeek((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    fetchWeek(monday).then(update, onError);
    return () => {
      isWanted = false;
    };
  }, [monday, chats, tasks, triggers]);

  useEffect(() => {
    let isWanted = true;
    const ids = new Set([...(week?.ended ?? []), ...(week?.left ?? [])].flatMap(({ project }) => project ?? []));
    // A project can be gone by now.
    const load = async (id: string) => [id, await fetchProjectFiles(id).catch(() => [])] as const;
    void Promise.all([...ids].map(load)).then((all) => isWanted && setFiles(new Map(all)));
    return () => {
      isWanted = false;
    };
  }, [week]);

  // The one before stays until the next one is there, but not under its name.
  return { week: week?.monday === monday ? week : null, files };
}

/** The runs that didn't get to their end, and why */
function Stopped({ automatic }: { automatic: WeekRuns[] }) {
  const allTexts = useTexts();
  const texts = allTexts.week;
  const language = useLanguage();
  const runs = automatic.flatMap(({ title, runs }) => runs.map((run) => ({ ...run, title })));
  const stopped = runs.filter(({ state }) => state === "stopped").sort((a, b) => a.at.localeCompare(b.at));
  if (stopped.length === 0) return null;
  return (
    <ul className="week-items">
      {stopped.map(({ at, chatId, title, problem }) => {
        const name = texts.onDay(nameWeekday(dayOf(at), language), title);
        return (
          <li key={at + title}>
            <FailedMark label={texts.stopped} />
            <div>
              {chatId ? <a href={chatLink(chatId)}>{name}</a> : <b>{name}</b>}
              <p>{problem ? explain(allTexts, problem) : allTexts.project.list.stopped}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

type CopiedProps = { title: string; report: Report; ref: Ref<HTMLDivElement>; onClose: () => void };

/** What was copied for others */
function Copied({ title, report, ref, onClose }: CopiedProps) {
  const texts = useTexts().week;
  return (
    <section className="report" aria-label={texts.copy}>
      <header>
        <span role="status">{texts.copied}</span>
        <button type="button" className="plain" onClick={onClose}>
          {texts.close}
        </button>
      </header>
      <div ref={ref}>
        <p>{title}</p>
        {report.map(({ name, lines }) => (
          <div key={name}>
            <h3>{name}</h3>
            <ul>
              {lines.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
