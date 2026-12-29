import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import { stateOf } from "../shared/chatState.ts";
import { localDay } from "../shared/days.ts";
import type { Project, ProjectFile } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { fetchProjectFiles } from "./api.ts";
import { useLanguage, useTexts } from "./language.ts";
import { CostNotes, MonthTotal, useUsage } from "./Spending.tsx";
import { conversationTable, tokenKinds } from "./usageTable.ts";

const TableGrid = lazy(() => import("./TableGrid.tsx"));

type Props = {
  project: Project;
  /** All conversations of the project */
  chats: ChatSummary[];
  experts: Expert[];
  onError: (error: unknown) => void;
};

/** What a project has used in a month, and what came out of it */
export function UsagePart({ project, chats, experts, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.projectUsage;
  const { records: all, ...choice } = useUsage(onError);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const records = useMemo(() => all?.filter((record) => record.project === project.id) ?? [], [all, project.id]);
  const table = useMemo(
    () => conversationTable(records, { texts: allTexts, chats, experts, projects: [] }),
    [records, allTexts, chats, experts],
  );

  useEffect(() => {
    fetchProjectFiles(project.id).then(setFiles, onError);
  }, [project.id]);

  const isInMonth = ({ updatedAt }: { updatedAt: string }) =>
    localDay(new Date(updatedAt)).startsWith(choice.month);
  const worked = chats.filter(isInMonth);
  const made = {
    requests: worked.filter((chat) => stateOf(chat) === "done").length,
    pullRequests: worked.flatMap(({ request }) => request?.pullRequests ?? []).length,
    results: files.filter((file) => file.kind === "files" && isInMonth(file)).length,
  };

  return (
    <>
      <section>
        <div className="spending">
          <MonthTotal {...choice} records={records} />
          <dl className="figures" aria-label={texts.made}>
            {(["requests", "pullRequests", "results"] as const).map((kind) => (
              <div key={kind}>
                <dt>{texts[kind]}</dt>
                <dd>{made[kind]}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      {all && records.length === 0 && <p className="dim">{allTexts.usagePage.none}</p>}
      {records.length > 0 && (
        <>
          <section>
            <h2>{texts.kinds}</h2>
            <TokenBar records={records} />
            <p className="small dim">{texts.kindsHint}</p>
          </section>
          <section>
            <h2>{texts.conversations}</h2>
            <Suspense>
              <TableGrid table={table} widest={18} />
            </Suspense>
            <CostNotes records={records} />
          </section>
        </>
      )}
    </>
  );
}

/** How the tokens divide into those from the cache, new ones and answers */
function TokenBar({ records }: { records: PricedUsage[] }) {
  const texts = useTexts().projectUsage;
  const language = useLanguage();
  const kinds = tokenKinds(records);
  return (
    <>
      <div className="kinds" aria-hidden="true">
        {kinds.map(({ kind, tokens }) => (
          <i key={kind} className={kind} style={{ flexGrow: tokens }} />
        ))}
      </div>
      <ul className="legend">
        {kinds.map(({ kind, tokens, share }) => (
          <li key={kind}>
            <i className={kind} />
            {texts[kind]} <b>{tokens.toLocaleString(language)}</b> ({share}%)
          </li>
        ))}
      </ul>
    </>
  );
}
