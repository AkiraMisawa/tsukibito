import { useEffect, useState, type FormEvent } from "react";
import { locales } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { translate, type Standard, type StandardDraft, type Standards } from "../shared/standards.ts";
import { addStandard, changeStandard, deleteStandard, fetchStandards, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import { useUnfinished, type Unfinished } from "./unfinished.ts";

type Repository = Standards["repositories"][number];

const NOTHING: StandardDraft = { name: "", items: [], repositories: null };

/** What the user has changed in a form. null while it is closed */
type Changes = Unfinished<Partial<Fields> | null>;

/** Does something with a standard and shows the outcome. Returns whether it worked. */
type Run = (work: Promise<unknown>) => Promise<boolean>;

/** What must hold in the code that the user reviews, and in which repositories */
export function StandardsPage() {
  const allTexts = useTexts();
  const texts = allTexts.standards;
  const [found, setFound] = useState<Standards | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const added = useUnfinished<Partial<Fields> | null>("standards new", null, { lasting: true });

  const run = async (work?: Promise<unknown>): Promise<boolean> => {
    setProblem(null);
    try {
      await work;
      setFound(await fetchStandards());
      return true;
    } catch (error) {
      setProblem(toProblem(error));
      return false;
    }
  };
  useEffect(() => void run(), []);

  const { standards = [], repositories = [] } = found ?? {};
  return (
    <PageMain>
      <div className="column standards">
        <p>{texts.intro}</p>
        {problem && (
          <p className="notice error" role="alert">
            {explain(allTexts, problem)}
          </p>
        )}
        {standards.map((standard) => (
          <StandardPart key={standard.id} standard={standard} known={repositories} run={run} />
        ))}
        {found &&
          (added.value ? (
            <section>
              <StandardForm
                draft={NOTHING}
                changes={added}
                known={repositories}
                onSave={async (draft) => {
                  if (await run(addStandard(draft))) added.finish();
                }}
              />
            </section>
          ) : (
            <button type="button" onClick={() => added.set({})}>
              {texts.add}
            </button>
          ))}
      </div>
    </PageMain>
  );
}

/** A standard, or the form to change it */
function StandardPart({ standard, known, run }: { standard: Standard; known: Repository[]; run: Run }) {
  const allTexts = useTexts();
  const texts = allTexts.standards;
  /** Whether it is gone after another click */
  const [removing, setRemoving] = useState(false);
  const { id, source, replaces } = standard;
  const shown = toShow(standard, allTexts);
  const changes = useUnfinished<Partial<Fields> | null>(`${id} standard`, null, { original: shown });

  if (changes.value) {
    return (
      <section aria-label={shown.name}>
        <StandardForm
          draft={shown}
          changes={changes}
          isShared={source === "shared"}
          known={known}
          onSave={async (draft) => {
            if (await run(changeStandard(id, draft))) changes.finish();
          }}
        />
      </section>
    );
  }
  return (
    <section aria-label={shown.name}>
      <header>
        <h2>{shown.name}</h2>
        <small>{texts.from[source]}</small>
        {!standard.problem && !removing && (
          <button type="button" aria-label={texts.editing(shown.name)} onClick={() => changes.set({})}>
            {shown.repositories?.length === 0 ? texts.choose : texts.edit}
          </button>
        )}
        {source === "own" && !removing && (
          <button type="button" onClick={() => setRemoving(true)}>
            {replaces ? texts.restore : texts.remove}
          </button>
        )}
        {removing && (
          <>
            <button
              type="button"
              className="alert"
              onClick={() => void run(deleteStandard(id)).then((worked) => worked && setRemoving(false))}
            >
              {texts.confirmRemove}
            </button>
            <button type="button" onClick={() => setRemoving(false)}>
              {texts.cancel}
            </button>
          </>
        )}
      </header>
      {standard.problem ? (
        <p className="alert small">{explain(allTexts, standard.problem)}</p>
      ) : (
        <Content standard={shown} known={known} />
      )}
    </section>
  );
}

function Content({ standard, known }: { standard: StandardDraft; known: Repository[] }) {
  const texts = useTexts().standards;
  const { items, repositories } = standard;
  const nameOf = (address: string) => known.find((one) => one.address === address)?.name ?? address;
  return (
    <details open={repositories?.length !== 0}>
      <summary>
        {repositories?.length === 0
          ? texts.nowhere
          : (repositories?.map(nameOf).join(", ") ?? texts.everywhere)}
        {` · ${texts.count(items.length)}`}
      </summary>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

/** What the form shows */
type Fields = {
  name: string;
  /** One per line */
  items: string;
  forAll: boolean;
  /** Addresses of those that the app knows */
  chosen: string[];
  /** Addresses of others, one per line */
  others: string;
};

type FormProps = {
  draft: StandardDraft;
  changes: Changes;
  isShared?: boolean;
  known: Repository[];
  onSave: (draft: StandardDraft) => Promise<void>;
};

function StandardForm({ draft, changes, isShared, known, onSave }: FormProps) {
  const allTexts = useTexts();
  const texts = allTexts.standards;
  const { repositories } = draft;
  const isKnown = (address: string) => known.some((one) => one.address === address);
  const { name, items, forAll, chosen, others }: Fields = {
    name: draft.name,
    items: draft.items.join("\n"),
    forAll: repositories === null,
    chosen: repositories?.filter(isKnown) ?? [],
    others: repositories?.filter((one) => !isKnown(one)).join("\n") ?? "",
    ...changes.value,
  };
  const change = (changed: Partial<Fields>) => changes.set((now) => ({ ...now, ...changed }));

  function save(event: FormEvent) {
    event.preventDefault();
    const addresses = [...new Set([...chosen, ...linesOf(others)])];
    void onSave({ name, items: linesOf(items), repositories: forAll ? null : addresses });
  }

  return (
    <form onSubmit={save}>
      <label>
        <b>{texts.name}</b>
        <input required value={name} onChange={({ target }) => change({ name: target.value })} />
      </label>
      <label>
        <b>{texts.items}</b>
        <small>{texts.itemsHint}</small>
        <textarea required rows={4} value={items} onChange={({ target }) => change({ items: target.value })} />
      </label>
      <fieldset>
        <legend>{texts.scope}</legend>
        <label>
          <input type="radio" checked={forAll} onChange={() => change({ forAll: true })} />
          {texts.all}
        </label>
        <label>
          <input type="radio" checked={!forAll} onChange={() => change({ forAll: false })} />
          {texts.chosen}
        </label>
        {!forAll && (
          <div className="chosen">
            {known.map(({ name, address }) => (
              <label key={address} title={address}>
                <input
                  type="checkbox"
                  checked={chosen.includes(address)}
                  onChange={({ target }) => {
                    const rest = chosen.filter((one) => one !== address);
                    change({ chosen: target.checked ? [...rest, address] : rest });
                  }}
                />
                {name}
              </label>
            ))}
            <textarea
              rows={2}
              aria-label={texts.others}
              placeholder={texts.others}
              value={others}
              onChange={({ target }) => change({ others: target.value })}
            />
          </div>
        )}
      </fieldset>
      {isShared && <p className="small dim">{texts.ownCopy}</p>}
      {changes.isOutdated && <p className="notice">{allTexts.outdated.replaced}</p>}
      <div className="choices">
        <button type="submit" className="main" disabled={!name.trim() || linesOf(items).length === 0}>
          {texts.save}
        </button>
        <button type="button" onClick={changes.finish}>
          {texts.cancel}
        </button>
      </div>
    </form>
  );
}

/** What comes with the app is in the language of the user. */
function toShow({ source, name, items, repositories }: Standard, texts: typeof locales.en): StandardDraft {
  const say = (text: string) => (source === "app" ? translate(text, locales.en, texts) : text);
  return { name: say(name), items: items.map(say), repositories };
}

const linesOf = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);
