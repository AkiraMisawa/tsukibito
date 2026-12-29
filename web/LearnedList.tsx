import { useState } from "react";
import type { Solution, Way } from "../shared/solutions.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { PermissionRow } from "./PermissionRow.tsx";

type Props = { solutions: Solution[]; onForget: (id: string) => void };

/** What has got commands past the sandbox on this computer, by repository. Closed at first, because nobody has to look after it. */
export function LearnedList({ solutions, onForget }: Props) {
  const { permissions, checks } = useTexts();
  const texts = permissions.learned;
  const language = useLanguage();
  const [forgotten, setForgotten] = useState<string[]>([]);
  const left = solutions.filter(({ id }) => !forgotten.includes(id));

  function forget(id: string) {
    setForgotten([...forgotten, id]);
    onForget(id);
  }

  return (
    <details>
      <summary>
        {texts.title} <span className="small">{checks.count(left.length)}</span>
      </summary>
      <p className="dim small">{texts.hint}</p>
      {Object.entries(Object.groupBy(left, ({ repository }) => repository)).map(([place, entries = []]) => (
        <section key={place} aria-label={place}>
          <h4>
            <code>{place}</code>
          </h4>
          <ul>
            {entries.map((one) => {
              const way = "command" in one ? texts.ways[one.kind](one.command) : texts.ways.program;
              const helped = texts.helped(one.uses, formatMoment(one.last, language));
              const by = one.model ? [texts.foundBy(one.model)] : [];
              return (
                <PermissionRow
                  key={one.id}
                  name={<code>{nameOf(one)}</code>}
                  about={[way, helped, ...by].join(" · ")}
                  action={texts.forget}
                  label={texts.forgetOf(nameOf(one))}
                  onAct={() => forget(one.id)}
                />
              );
            })}
          </ul>
        </section>
      ))}
    </details>
  );
}

function nameOf(way: Way): string {
  switch (way.kind) {
    case "program":
      return way.program;
    case "instead":
      return way.instead;
    case "outside":
      return way.command;
    default:
      return way.target;
  }
}
