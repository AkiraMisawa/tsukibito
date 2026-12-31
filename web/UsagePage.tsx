import { lazy, Suspense, useMemo, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import { useLanguage, useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import { CostNotes, MonthTotal, useUsage } from "./Spending.tsx";
import { formatSpent, usageBars, usageTable, type Bar, type Grouping } from "./usageTable.ts";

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
  const { records: known, ...choice } = useUsage(onError);
  const [grouping, setGrouping] = useState<Grouping>("expert");
  const records = known ?? [];
  const names = { texts: allTexts, chats, experts, projects };
  const table = useMemo(
    () => usageTable(records, grouping, names),
    [known, grouping, allTexts, chats, experts, projects],
  );
  const { inDollars, bars } = usageBars(records, names);

  return (
    <PageMain>
      <div className="column wide">
        <div className="spending">
          <MonthTotal {...choice} records={records} />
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
                  format={(value, precision) =>
                    formatSpent(
                      { cost: inDollars ? value : null, tokens: value, complete: true },
                      allTexts,
                      language,
                      precision,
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
        {known && records.length === 0 && <p className="dim">{texts.none}</p>}
        {records.length > 0 && (
          <>
            <Suspense>
              <TableGrid key={grouping} table={table} />
            </Suspense>
            <CostNotes records={records} />
          </>
        )}
      </div>
    </PageMain>
  );
}

type BarProps = {
  bar: Bar;
  /** The largest total of all bars */
  most: number;
  format: (value: number, precision: "rough" | "exact") => string;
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
        <b>{format(own + automatic, "rough")}</b>
      </span>
      <span className="tip">
        <span>
          <i className="own" />
          <b>{format(own, "exact")}</b> {texts.own}
        </span>
        <span>
          <i className="automatic" />
          <b>{format(automatic, "exact")}</b> {texts.automatic}
        </span>
      </span>
    </div>
  );
}
