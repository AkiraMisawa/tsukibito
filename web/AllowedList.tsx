import { useState, type FormEvent } from "react";
import { endOf, repositoryOf, type Allowed, type Offer, type Target } from "../shared/permissions.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { allowForGood, takeBack, toProblem } from "./api.ts";
import { formatDay, formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { PermissionRow } from "./PermissionRow.tsx";

const idOf = ({ kind, target, repository = "" }: Target) => `${kind}:${repository}:${target}`;

export type AllowedLists = {
  current: Allowed[];
  /** What has ended, because it wasn't used for long */
  unused: Allowed[];
  /** Sites that could stand in one line */
  offers: Offer[];
};

type Props = AllowedLists & {
  /** Loads the lists again */
  onAdd: () => Promise<void>;
  onError: (error: unknown) => void;
};

/**
 * All that the user has allowed for good: first what holds everywhere, then by repository. They take
 * it back here, and can allow a site ahead or several together. At the end stands what has ended.
 */
export function AllowedList({ current, unused, offers, onAdd, onError }: Props) {
  const allTexts = useTexts();
  const { permissions: texts, checks } = allTexts;
  const language = useLanguage();
  /** What was taken back since the page was opened. It stays in the list, to allow it again. */
  const [removed, setRemoved] = useState<string[]>([]);
  const [site, setSite] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const { everywhere = [], ...repositories } = Object.groupBy(current, (entry) => repositoryOf(entry) ?? "everywhere");

  async function allow({ kind, target, repository }: Target) {
    await allowForGood([{ kind, target, repository }]);
    setRemoved([]);
    await onAdd();
  }

  async function allowSite(event: FormEvent) {
    event.preventDefault();
    try {
      await allow({ kind: "site", target: site });
      setSite("");
      setProblem(null);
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

  const nameOf = ({ kind, target }: Target) =>
    kind === "tools" || kind === "repository" || kind === "browser" ? texts[kind](target) : <code>{target}</code>;

  function describe(entry: Allowed) {
    const { kind, target, since, uses, last } = entry;
    const isRemoved = removed.includes(idOf(entry));
    const day = formatDay(since, language);
    const usage = last ? texts.used(day, uses, formatMoment(last, language)) : texts.unused(day);
    const reach = kind === "folder" || kind === "connection" || kind === "command" ? texts.reach[kind] : [];
    return (
      <PermissionRow
        key={idOf(entry)}
        name={nameOf(entry)}
        about={isRemoved ? texts.removed : [reach, usage].flat().join(" · ")}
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
      <h4>{texts.everywhere}</h4>
      <ul>
        {everywhere.map(describe)}
        {offers.map(({ target, sites, pages }) => (
          <PermissionRow
            key={target}
            name={texts.offer(target)}
            about={texts.offerAbout(sites.length, pages)}
            action={texts.allowAlways}
            label={texts.allowAlwaysOf(target)}
            onAct={() => void allow({ kind: "site", target }).catch(onError)}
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
      {Object.keys(repositories).length > 0 && <h4>{texts.byRepository}</h4>}
      {Object.entries(repositories).map(([repository, entries = []]) => (
        <details key={repository}>
          <summary>
            <code>{repository}</code> <span className="dim small">{checks.count(entries.length)}</span>
          </summary>
          <ul>{entries.map(describe)}</ul>
        </details>
      ))}
      {unused.length > 0 && (
        <details>
          <summary>
            {texts.ended} <span className="dim small">{checks.count(unused.length)}</span>
          </summary>
          <ul>
            {unused.map((entry) => (
              <PermissionRow
                key={idOf(entry)}
                name={
                  <>
                    {repositoryOf(entry) && <code>{repositoryOf(entry)} </code>}
                    {nameOf(entry)}
                  </>
                }
                about={texts.endedAbout(
                  formatDay(endOf(entry).toISOString(), language),
                  entry.last && formatDay(entry.last, language),
                )}
                action={texts.undo}
                label={texts.undoOf(entry.target)}
                onAct={() => void allow(entry).catch(onError)}
              />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
