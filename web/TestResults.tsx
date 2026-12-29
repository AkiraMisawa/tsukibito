import type { Tests } from "../shared/chat.ts";
import { useTexts } from "./language.ts";
import { Said } from "./Said.tsx";

/** What the app knows about the tests of a change. What is missing comes first. */
export function TestResults({ tests }: { tests: Tests }) {
  const texts = useTexts().tests;
  const { standing, tried, said } = tests;
  if (standing === "unneeded") return <p className="small dim">{texts.unneeded}</p>;
  return (
    <section className="tests" aria-label={texts.label}>
      {standing !== "passed" && (
        <div className="notice">
          <strong>{texts[standing]}</strong>
          {tried.length === 0 && <p>{texts.none}</p>}
          <Said text={said} />
        </div>
      )}
      <ul role="list">
        {tried.map(({ command, result, exitCode }) => (
          <li key={command}>
            <code>{command}</code>
            <span className={result === "passed" ? undefined : "missing"}>{texts.results[result](exitCode)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
