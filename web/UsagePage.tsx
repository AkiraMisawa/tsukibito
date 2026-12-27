import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import type { UsageReport } from "../shared/usage.ts";
import { fetchUsage } from "./api.ts";
import { thisMonth } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { settingsFileLink } from "./place.ts";
import {
  coveredByPlan,
  formatDollars,
  formatSpent,
  spent,
  unreportedIn,
  usageBars,
  usageTable,
  type Bar,
  type Grouping,
} from "./usageTable.ts";

const TableGrid = lazy(() => import("./TableGrid.tsx"));
const GROUPINGS: Grouping[] = ["expert", "project", "chat", "model", "day"];
/** Leaves room for the total beside the longest bar */
const LONGEST_BAR = "(100% - 9.5em)";

type Props = {
  chats: ChatSummary[];
  experts: Expert[];
  projects: Project[];
  onError: (error: unknown) => void;
};

/** What was spent on what in a month */
export function UsagePage({ chats, experts, projects, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.usagePage;
  const language = useLanguage();
  const [current] = useState(() => thisMonth());
  const [month, setMonth] = useState(current);
  const [grouping, setGrouping] = useState<Grouping>("expert");
  const [report, setReport] = useState<UsageReport | null>(null);

  useEffect(() => {
    let current = true;
    fetchUsage(month).then((report) => current && setReport(report), onError);
    return () => {
      current = false;
    };
  }, [month]);

  const records = report?.records ?? [];
  const names = { texts: allTexts, chats, experts, projects };
  const table = useMemo(
    () => usageTable(records, grouping, names),
    [report, grouping, allTexts, chats, experts, projects],
  );
  const { inDollars, bars } = usageBars(records, names);
  const total = spent(records);
  const covered = coveredByPlan(records);
  const unreported = unreportedIn(records);
  const unpriced = new Set(
    records.flatMap(({ cost, model, unreported }) => (cost === null && !unreported ? model : [])),
  );

  return (
    <main>
      <div className="column wide">
        <div className="spending">
          <div>
            <select
              aria-label={texts.month}
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            >
              {[...new Set([current, ...(report?.months ?? [])])].map((month) => (
                <option key={month} value={month}>
                  {formatMonth(month, language)}
                </option>
              ))}
            </select>
            <p className="total">{formatSpent(total, allTexts, language)}</p>
            {total.cost !== null && (
              <p className="dim small">{texts.tokens(total.tokens.toLocaleString(language))}</p>
            )}
            {covered > 0 && (
              <p className="dim small">{texts.coveredByPlan(formatDollars(covered))}</p>
            )}
          </div>
          {bars.length > 0 && (
            <div className="bars" role="group" aria-labelledby="bars">
              <div className="legend">
                <h2 id="bars">{inDollars ? texts.costByExpert : texts.tokensByExpert}</h2>
                <span>
                  <i className="own" />
                  {texts.own}
                </span>
                <span>
                  <i className="automatic" />
                  {texts.automatic}
                </span>
              </div>
              {bars.map((bar) => (
                <BarLine
                  key={bar.name}
                  bar={bar}
                  most={Math.max(...bars.map(({ own, automatic }) => own + automatic))}
                  format={(value) =>
                    formatSpent(
                      { cost: inDollars ? value : null, tokens: value, complete: true },
                      allTexts,
                      language,
                    )
                  }
                />
              ))}
            </div>
          )}
        </div>
        <div className="tabs" role="group" aria-label={texts.groupBy}>
          {GROUPINGS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={grouping === name}
              onClick={() => setGrouping(name)}
            >
              {texts.groups[name]}
            </button>
          ))}
        </div>
        {report && records.length === 0 && <p className="dim">{texts.none}</p>}
        {records.length > 0 && (
          <>
            <Suspense>
              <TableGrid key={grouping} table={table} />
            </Suspense>
            {unpriced.size > 0 && (
              <p className="notice">
                {texts.noPrice([...unpriced].join(", "))}{" "}
                <a href={settingsFileLink("prices")}>{texts.addPrice}</a>
              </p>
            )}
            {unreported > 0 && (
              <p className="notice">{texts.unreported(unreported.toLocaleString(language))}</p>
            )}
            <small>{texts.hint}</small>
          </>
        )}
      </div>
    </main>
  );
}

type BarProps = {
  bar: Bar;
  /** The largest total of all bars */
  most: number;
  format: (value: number) => string;
};

function BarLine({ bar: { name, own, automatic }, most, format }: BarProps) {
  const texts = useTexts().usagePage;
  const width = (value: number) => ({ width: `calc(${LONGEST_BAR} * ${value / (most || 1)})` });
  return (
    <div className="bar" tabIndex={0}>
      <span title={name}>{name}</span>
      <span className="track">
        {own > 0 && <i className="own" style={width(own)} />}
        {automatic > 0 && <i className="automatic" style={width(automatic)} />}
        <b>{format(own + automatic)}</b>
      </span>
      <span className="tip">
        <span>
          <i className="own" />
          <b>{format(own)}</b> {texts.own}
        </span>
        <span>
          <i className="automatic" />
          <b>{format(automatic)}</b> {texts.automatic}
        </span>
      </span>
    </div>
  );
}

function formatMonth(month: string, language: string): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(year!, number! - 1).toLocaleDateString(language, {
    year: "numeric",
    month: "long",
  });
}
