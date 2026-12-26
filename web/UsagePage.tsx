import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { UsageReport } from "../shared/usage.ts";
import { fetchUsage } from "./api.ts";
import { useLanguage, useTexts } from "./language.ts";
import { formatNumber } from "./table.ts";
import { DOLLARS, spent, splitByOrigin, usageTable, type Grouping } from "./usageTable.ts";

const TableGrid = lazy(() => import("./TableGrid.tsx"));
const GROUPINGS: Grouping[] = ["expert", "chat", "model", "day"];

type Props = {
  chats: ChatSummary[];
  experts: Expert[];
  /** Where prices can be set */
  configPath: string;
  onError: (error: unknown) => void;
};

/** What was spent on what in a month */
export function UsagePage({ chats, experts, configPath, onError }: Props) {
  const texts = useTexts().usagePage;
  const language = useLanguage();
  const [thisMonth] = useState(() => monthOf(new Date()));
  const [month, setMonth] = useState(thisMonth);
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
  const table = useMemo(
    () => usageTable(records, grouping, { texts, chats, experts }),
    [report, grouping, texts, chats, experts],
  );
  const total = spent(records);
  const automatic = spent(splitByOrigin(records)[0]);
  const cost = (value: number | null) => formatNumber(value ?? 0, DOLLARS);
  const tokens = (value: number) => value.toLocaleString(language);
  const unpriced = new Set(records.flatMap(({ cost, model }) => (cost === null ? model : [])));

  return (
    <main>
      <div className="page wide">
        <h2>{texts.title}</h2>
        <div className="filters">
          <select
            aria-label={texts.month}
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          >
            {[...new Set([thisMonth, ...(report?.months ?? [])])].map((month) => (
              <option key={month}>{month}</option>
            ))}
          </select>
          <div className="filters" role="group" aria-label={texts.groupBy}>
            {GROUPINGS.map((name) => (
              <button
                key={name}
                type="button"
                className="quiet"
                aria-pressed={grouping === name}
                onClick={() => setGrouping(name)}
              >
                {texts.groups[name]}
              </button>
            ))}
          </div>
        </div>
        {report && records.length === 0 && <p className="none">{texts.none}</p>}
        {records.length > 0 && (
          <>
            <p>
              {texts.total(cost(total.cost), tokens(total.tokens))}{" "}
              {automatic.tokens > 0 &&
                texts.automaticPart(cost(automatic.cost), tokens(automatic.tokens))}
            </p>
            <Suspense>
              <TableGrid key={grouping} table={table} />
            </Suspense>
            {unpriced.size > 0 && (
              <p className="notice">{texts.noPrice([...unpriced].join(", "), configPath)}</p>
            )}
            <small>{texts.hint}</small>
          </>
        )}
      </div>
    </main>
  );
}

function monthOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
