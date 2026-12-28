import { useState, type FormEvent } from "react";
import type { Allowed, Target } from "../shared/permissions.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { allowForGood, takeBack, toProblem } from "./api.ts";
import { formatDay, formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { PermissionRow } from "./PermissionRow.tsx";

/** After this, an entry looks as if nobody needs it any more. */
const LONG_MS = 90 * 24 * 60 * 60 * 1000;

const idOf = ({ kind, target }: Target) => `${kind}:${target}`;

type Props = {
  allowed: Allowed[];
  /** Loads the list again */
  onAdd: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** All that the user has allowed for good. They take it back here, and can allow a site ahead. */
export function AllowedList({ allowed, onAdd, onError }: Props) {
  const allTexts = useTexts();
  const { permissions: texts } = allTexts;
  const language = useLanguage();
  /** What was taken back since the page was opened. It stays in the list, to allow it again. */
  const [removed, setRemoved] = useState<string[]>([]);
  const [site, setSite] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);

  async function allowSite(event: FormEvent) {
    event.preventDefault();
    try {
      await allowForGood([{ kind: "site", target: site }]);
      setSite("");
      setProblem(null);
      setRemoved([]);
      await onAdd();
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  async function change(entry: Allowed) {
    const id = idOf(entry);
    if (removed.includes(id)) {
      await allowForGood([entry]);
      setRemoved(removed.filter((one) => one !== id));
    } else {
      await takeBack(entry);
      setRemoved([...removed, id]);
    }
  }

  function describe(entry: Allowed) {
    const { kind, target, since, uses, last } = entry;
    const isRemoved = removed.includes(idOf(entry));
    const day = formatDay(since, language);
    return (
      <PermissionRow
        key={idOf(entry)}
        name={kind === "site" ? <code>{target}</code> : texts[kind](target)}
        about={isRemoved ? texts.removed : last ? texts.used(day, uses, formatMoment(last, language)) : texts.unused(day)}
        warning={!isRemoved && Date.now() - Date.parse(last ?? since) > LONG_MS && texts.old}
        isRemoved={isRemoved}
        action={isRemoved ? texts.undo : texts.remove}
        label={(isRemoved ? texts.undoOf : texts.removeOf)(target)}
        onAct={() => void change(entry).catch(onError)}
      />
    );
  }

  return (
    <>
      <h3>{texts.list}</h3>
      <p className="dim small">{texts.listHint}</p>
      <ul>{allowed.map(describe)}</ul>
      <form onSubmit={(event) => void allowSite(event)}>
        <label>
          {texts.ahead}
          <input
            type="text"
            value={site}
            placeholder={texts.placeholder}
            onChange={({ target }) => setSite(target.value)}
          />
        </label>
        <button type="submit" disabled={!site.trim()}>
          {texts.allow}
        </button>
      </form>
      {problem && (
        <p className="alert" role="alert">
          {explain(allTexts, problem)}
        </p>
      )}
    </>
  );
}
