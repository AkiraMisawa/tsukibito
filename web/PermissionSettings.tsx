import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { covers, targetOf, type Allowed, type ShownPassed, type Target } from "../shared/permissions.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { allowForGood, fetchPassed, fetchPermissions, takeBack, toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink, PERMISSIONS } from "./place.ts";
import { useAim } from "./useAim.ts";

/** After this, an entry looks as if nobody needs it any more. */
const LONG_MS = 90 * 24 * 60 * 60 * 1000;
/** How many entries of the judge show at first */
const FEW = 5;

const idOf = ({ kind, target }: Target) => `${kind}:${target}`;

type Props = {
  /** The settings about it */
  children: ReactNode;
  /** Whether the user has come for this part */
  isAim: boolean;
  onError: (error: unknown) => void;
};

/**
 * When the user is asked. Lists what they have allowed for good, with the way to take it back and to
 * allow a site ahead, and what the judge let pass.
 */
export function PermissionSettings({ children, isAim, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.permissions;
  const [list, setList] = useState<Allowed[] | null>(null);
  const [passed, setPassed] = useState<ShownPassed[]>([]);
  const [showsAll, setShowsAll] = useState(false);
  /** What was taken back since the page was opened. It stays in the list, to allow it again. */
  const [removed, setRemoved] = useState<string[]>([]);
  const [site, setSite] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const section = useAim(isAim, list !== null);

  const load = () => fetchPermissions().then(setList);
  useEffect(() => void Promise.all([load(), fetchPassed().then(setPassed)]).catch(onError), []);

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

  async function allow(target: Target) {
    await allowForGood([target]);
    setRemoved(removed.filter((id) => id !== idOf(target)));
    await load();
  }

  if (!list) return null;
  return (
    <section ref={section} data-group={PERMISSIONS} className="record" aria-label={texts.title}>
      <h2>{texts.title}</h2>
      <p>{texts.intro}</p>
      {children}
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
      <h3>{texts.passed}</h3>
      <p className="dim small">{texts.passedHint}</p>
      {passed.length === 0 && <p className="dim">{texts.nonePassed}</p>}
      <ul>
        {(showsAll ? passed : passed.slice(0, FEW)).map((entry) => {
          const target = targetOf(entry.step);
          const isOpen = target && !list.some((one) => covers(one, target) && !removed.includes(idOf(one)));
          return (
            <PassedEntry
              key={entry.id}
              entry={entry}
              target={isOpen ? target : null}
              onAllow={(target) => void allow(target).catch(onError)}
            />
          );
        })}
      </ul>
      {!showsAll && passed.length > FEW && (
        <button type="button" className="plain" onClick={() => setShowsAll(true)}>
          {texts.allPassed(passed.length)}
        </button>
      )}
    </section>
  );
}

type PassedProps = {
  entry: ShownPassed;
  /** What the user could allow for good instead */
  target: Target | null;
  onAllow: (target: Target) => void;
};

function PassedEntry({ entry: { at, chatId, step, reason, title }, target, onAllow }: PassedProps) {
  const texts = useTexts().permissions;
  const language = useLanguage();
  return (
    <li>
      <time dateTime={at}>{formatMoment(at, language)}</time>
      <div>
        <code>{step.kind === "page" ? step.url : `${step.server} / ${step.tool}`}</code>
        {step.kind === "tool" && !step.readOnly && <code className="dim">{step.input}</code>}
        <span className="small">{reason}</span>
        {title && <a href={chatLink(chatId)}>{title}</a>}
      </div>
      {target && (
        <button type="button" aria-label={texts.allowAlwaysOf(target.target)} onClick={() => onAllow(target)}>
          {texts.allowAlways}
        </button>
      )}
    </li>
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
