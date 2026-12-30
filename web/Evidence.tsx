import { Fragment, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Evidence, EvidenceDetails, Ran } from "../shared/conditions.ts";
import { fetchEvidence } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { splitOutput } from "./outputTables.ts";

const TableGrid = lazy(() => import("./TableGrid.tsx"));

type Props = {
  /** What was seen of a condition, the latest last */
  evidence: Evidence[];
  /** Whoever says what it shows */
  name: string;
};

/** What shows whether a condition holds, and below it what was seen before */
export function EvidenceList({ evidence, name }: Props) {
  const texts = useTexts().conditions.evidence;
  const language = useLanguage();
  const [last, ...earlier] = evidence.toReversed();
  if (!last) return null;
  return (
    <>
      <EvidenceView key={last.id} evidence={last} name={name} />
      {/* That something has changed after these goes without saying. */}
      {earlier.map((each) => (
        <Folded
          key={each.id}
          summary={`${texts.earlier(formatMoment(each.at, language))}: ${each.holds ? texts.holds : texts.fails} · ${each.said || texts.looked}`}
        >
          <EvidenceView evidence={{ ...each, outdated: undefined }} name={name} />
        </Folded>
      ))}
      {evidence.some(({ byUser }) => !byUser) && <p className="dim small">{texts.keptByApp}</p>}
    </>
  );
}

/** Reads what is in it only once somebody opens it. */
function Folded({ summary, children }: { summary: string; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details onToggle={({ currentTarget }) => currentTarget.open && setOpened(true)}>
      <summary>{summary}</summary>
      {opened && children}
    </details>
  );
}

type ViewProps = { evidence: Evidence; name: string };

function EvidenceView({ evidence: { id, holds, byUser, said, at, outdated }, name }: ViewProps) {
  const texts = useTexts().conditions.evidence;
  const language = useLanguage();
  /** undefined while they are being read, null if they are gone */
  const [details, setDetails] = useState<EvidenceDetails | null>();

  useEffect(() => {
    if (byUser) return;
    let current = true;
    const show = (found: EvidenceDetails | null) => current && setDetails(found);
    fetchEvidence(id).then(show, () => show(null));
    return () => {
      current = false;
    };
  }, [id, byUser]);

  const result = holds ? texts.holds : texts.fails;
  return (
    <>
      <dl>
        <dt>{texts.result}</dt>
        <dd className={holds ? undefined : "bad"}>{outdated ? texts.outdated(result) : result}</dd>
        <dt>{texts.at}</dt>
        <dd>{formatMoment(at, language)}</dd>
        <dt>{byUser ? texts.byUser : texts.said(name)}</dt>
        <dd>{said || texts.looked}</dd>
      </dl>
      {details === null && <p className="dim">{texts.gone}</p>}
      {details?.ran.map((ran, index) => <RanView key={index} ran={ran} />)}
      {details?.pictures.map((picture) => (
        <Fragment key={picture}>
          <h4>{texts.picture}</h4>
          <img src={`/api/pictures/${picture}`} alt={texts.picture} />
        </Fragment>
      ))}
    </>
  );
}

function RanView({ ran: { command, exitCode, seconds, output, cut } }: { ran: Ran }) {
  const texts = useTexts().conditions.evidence;
  return (
    <>
      <h4>
        <code>{command}</code>
      </h4>
      <p className="dim small">
        {texts.ended(exitCode, seconds)}
        {cut && ` · ${texts.cut}`}
      </p>
      {output ? <OutputView output={output} /> : <p className="dim">{texts.noOutput}</p>}
    </>
  );
}

/** What a command has written, with its tables as grids */
function OutputView({ output }: { output: string }) {
  const parts = useMemo(() => splitOutput(output), [output]);
  return (
    <Suspense fallback={<pre>{output}</pre>}>
      {parts.map((part, index) => (typeof part === "string" ? <pre key={index}>{part}</pre> : <TableGrid key={index} table={part} />))}
    </Suspense>
  );
}
