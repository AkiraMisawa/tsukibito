import { useEffect, useState } from "react";
import type { PricedUsage, UsageReport } from "../shared/usage.ts";
import { fetchUsage } from "./api.ts";
import { thisMonth } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { settingsFileLink } from "./place.ts";
import { coveredByPlan, formatDollars, formatSpent, spent, unreportedIn } from "./usageTable.ts";

/** The records of one month, this one at first. null until they are there */
export function useUsage(onError: (error: unknown) => void) {
  const [current] = useState(() => thisMonth());
  const [month, setMonth] = useState(current);
  const [report, setReport] = useState<UsageReport | null>(null);

  useEffect(() => {
    let current = true;
    fetchUsage(month).then((report) => current && setReport(report), onError);
    return () => {
      current = false;
    };
  }, [month]);

  const months = [...new Set([current, ...(report?.months ?? [])])];
  return { month, setMonth, months, records: report?.records ?? null };
}

type MonthProps = Omit<ReturnType<typeof useUsage>, "records"> & { records: PricedUsage[] };

/** What a month has cost, with the choice of the month */
export function MonthTotal({ month, setMonth, months, records }: MonthProps) {
  const allTexts = useTexts();
  const texts = allTexts.usagePage;
  const language = useLanguage();
  const total = spent(records);
  const covered = coveredByPlan(records);
  return (
    <div>
      <select aria-label={texts.month} value={month} onChange={(event) => setMonth(event.target.value)}>
        {months.map((month) => (
          <option key={month} value={month}>
            {formatMonth(month, language)}
          </option>
        ))}
      </select>
      <p className="total">{formatSpent(total, allTexts, language, "exact")}</p>
      {total.cost !== null && (
        <p className="dim small">{texts.tokens(total.tokens.toLocaleString(language))}</p>
      )}
      {covered > 0 && <p className="dim small">{texts.coveredByPlan(formatDollars(covered))}</p>}
    </div>
  );
}

/** What the cost lacks, and how it is counted */
export function CostNotes({ records }: { records: PricedUsage[] }) {
  const texts = useTexts().usagePage;
  const language = useLanguage();
  const unreported = unreportedIn(records);
  const unpriced = new Set(
    records.flatMap(({ cost, model, unreported }) => (cost === null && !unreported ? model : [])),
  );
  return (
    <>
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
  );
}

function formatMonth(month: string, language: string): string {
  const [year, number] = month.split("-").map(Number);
  return new Date(year!, number! - 1).toLocaleDateString(language, {
    year: "numeric",
    month: "long",
  });
}
