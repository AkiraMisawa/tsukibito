import { useEffect, useState, type FormEvent } from "react";
import type { Allowed, Target } from "../shared/permissions.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { allowForGood, fetchPermissions, takeBack, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { PERMISSIONS } from "./place.ts";
import { useAim } from "./useAim.ts";

/** After this, an entry looks as if nobody needs it any more. */
const LONG_MS = 90 * 24 * 60 * 60 * 1000;

const idOf = ({ kind, target }: Target) => `${kind}:${target}`;

type Props = {
  /** Whether the user has come for this part */
  isAim: boolean;
  onError: (error: unknown) => void;
};

/** What the user has allowed for good, with the way to take it back and to allow a site ahead */
export function PermissionSettings({ isAim, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.permissions;
  const [list, setList] = useState<Allowed[] | null>(null);
  /** What was taken back since the page was opened. It stays in the list, to allow it again. */
  const [removed, setRemoved] = useState<string[]>([]);
  const [site, setSite] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const section = useAim(isAim, list !== null);

  const load = () => fetchPermissions().then(setList);
  useEffect(() => void load().catch(onError), []);

  async function allowSite(event: FormEvent) {
    event.preventDefault();
    try {
      await allowForGood([{ kind: "site", target: site }]);
      setSite("");
      setProblem(null);
      setRemoved([]);
      await load();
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

  if (!list) return null;
  return (
    <section ref={section} data-group={PERMISSIONS} className="record" aria-label={texts.title}>
      <h2>{texts.title}</h2>
      <p>{texts.intro}</p>
      <h3>{texts.list}</h3>
      {list.length === 0 && <p className="dim">{texts.none}</p>}
      <ul>
        {list.map((entry) => (
          <Entry
            key={idOf(entry)}
            entry={entry}
            isRemoved={removed.includes(idOf(entry))}
            onChange={() => void change(entry).catch(onError)}
          />
        ))}
      </ul>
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
      <p className="dim small">{texts.hint}</p>
    </section>
  );
}

type EntryProps = { entry: Allowed; isRemoved: boolean; onChange: () => void };

function Entry({ entry, isRemoved, onChange }: EntryProps) {
  const texts = useTexts().permissions;
  const language = useLanguage();
  const { kind, target, since, uses, last } = entry;
  const isOld = Date.now() - Date.parse(last ?? since) > LONG_MS;
  return (
    <li>
      <time dateTime={since}>{formatMoment(since, language)}</time>
      <div>
        <span className={isRemoved ? "dim" : undefined}>
          {kind === "site" ? <code>{target}</code> : texts.tools(target)}
        </span>
        <span className="dim small">
          {isRemoved ? texts.removed : last ? texts.used(uses, formatMoment(last, language)) : texts.unused}
        </span>
        {!isRemoved && isOld && <span className="alert small">{texts.old}</span>}
      </div>
      <button type="button" aria-label={(isRemoved ? texts.undoOf : texts.removeOf)(target)} onClick={onChange}>
        {isRemoved ? texts.undo : texts.remove}
      </button>
    </li>
  );
}
