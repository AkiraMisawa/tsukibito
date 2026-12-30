import { useState } from "react";
import { useTexts } from "./language.ts";
import { PermissionRow } from "./PermissionRow.tsx";

type Props = {
  title: string;
  hint: string;
  /** `repository` is the place of it */
  entries: { id: string; repository: string; name: string; isCode?: boolean; about: string[] }[];
  onForget: (id: string) => void;
};

/** What the app has learned by itself, by repository. Closed at first, because nobody has to look after it. */
export function ForgettableList({ title, hint, entries, onForget }: Props) {
  const { permissions, checks } = useTexts();
  const texts = permissions.learned;
  const [forgotten, setForgotten] = useState<string[]>([]);
  const left = entries.filter(({ id }) => !forgotten.includes(id));

  function forget(id: string) {
    setForgotten([...forgotten, id]);
    onForget(id);
  }

  return (
    <details>
      <summary>
        {title} <span className="small">{checks.count(left.length)}</span>
      </summary>
      <p className="dim small">{hint}</p>
      {Object.entries(Object.groupBy(left, ({ repository }) => repository)).map(([place, some = []]) => (
        <section key={place} aria-label={place}>
          <h4>
            <code>{place}</code>
          </h4>
          <ul>
            {some.map(({ id, name, isCode, about }) => (
              <PermissionRow
                key={id}
                name={isCode ? <code>{name}</code> : name}
                about={about.join(" · ")}
                action={texts.forget}
                label={texts.forgetOf(name)}
                onAct={() => forget(id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </details>
  );
}
