import { useEffect, useState, type FormEvent } from "react";
import { locales } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { translate, type Standard, type StandardDraft, type Standards } from "../shared/standards.ts";
import { addStandard, changeStandard, deleteStandard, fetchStandards, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";

type Repository = Standards["repositories"][number];

const NEW = "";
const NOTHING: StandardDraft = { name: "", items: [], repositories: null };

/** What must hold in the code that the user reviews, and in which repositories */
export function StandardsPage() {
  const allTexts = useTexts();
  const texts = allTexts.standards;
  const [found, setFound] = useState<Standards | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The id of the one that the user changes. NEW stands for another one */
  const [editing, setEditing] = useState<string | null>(null);
  /** The id of the one that is gone after another click */
  const [removing, setRemoving] = useState<string | null>(null);

  /** Returns whether it worked. */
  async function run(work?: Promise<unknown>): Promise<void> {
    setProblem(null);
    try {
      await work;
      setFound(await fetchStandards());
      setEditing(null);
      setRemoving(null);
    } catch (error) {
      setProblem(toProblem(error));
    }
  }
  useEffect(() => void run(), []);

  const { standards = [], repositories = [] } = found ?? {};
  const form = (draft: StandardDraft, save: (draft: StandardDraft) => Promise<unknown>, isShared = false) => (
    <StandardForm
      draft={draft}
      isShared={isShared}
      known={repositories}
      onSave={(draft) => run(save(draft))}
      onCancel={() => setEditing(null)}
    />
  );
  return (
    <main>
      <div className="column standards">
        <p>{texts.intro}</p>
        {problem && (
          <p className="notice error" role="alert">
            {explain(allTexts, problem)}
          </p>
        )}
        {standards.map((standard) => {
          const { id, source, replaces } = standard;
          const shown = toShow(standard, allTexts);
          return (
            <section key={id} aria-label={shown.name}>
              {editing === id ? (
                form(shown, (draft) => changeStandard(id, draft), source === "shared")
              ) : (
                <>
                  <header>
                    <h2>{shown.name}</h2>
                    <small>{texts.from[source]}</small>
                    {!standard.problem && removing !== id && (
                      <button type="button" aria-label={texts.editing(shown.name)} onClick={() => setEditing(id)}>
                        {shown.repositories?.length === 0 ? texts.choose : texts.edit}
                      </button>
                    )}
                    {source === "own" && removing !== id && (
                      <button type="button" onClick={() => setRemoving(id)}>
                        {replaces ? texts.restore : texts.remove}
                      </button>
                    )}
                    {removing === id && (
                      <>
                        <button type="button" className="alert" onClick={() => void run(deleteStandard(id))}>
                          {texts.confirmRemove}
                        </button>
                        <button type="button" onClick={() => setRemoving(null)}>
                          {texts.cancel}
                        </button>
                      </>
                    )}
                  </header>
                  {standard.problem ? (
                    <p className="alert small">{explain(allTexts, standard.problem)}</p>
                  ) : (
                    <Content standard={shown} known={repositories} />
                  )}
                </>
              )}
            </section>
          );
        })}
        {found &&
          (editing === NEW ? (
            <section>{form(NOTHING, addStandard)}</section>
          ) : (
            <button type="button" onClick={() => setEditing(NEW)}>
              {texts.add}
            </button>
          ))}
      </div>
    </main>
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

type FormProps = {
  draft: StandardDraft;
  isShared: boolean;
  known: Repository[];
  onSave: (draft: StandardDraft) => Promise<void>;
  onCancel: () => void;
};

function StandardForm({ draft, isShared, known, onSave, onCancel }: FormProps) {
  const texts = useTexts().standards;
  const { repositories } = draft;
  const isKnown = (address: string) => known.some((one) => one.address === address);
  const [name, setName] = useState(draft.name);
  const [items, setItems] = useState(draft.items.join("\n"));
  const [forAll, setForAll] = useState(repositories === null);
  const [chosen, setChosen] = useState(repositories?.filter(isKnown) ?? []);
  const [others, setOthers] = useState(repositories?.filter((one) => !isKnown(one)).join("\n") ?? "");

  function save(event: FormEvent) {
    event.preventDefault();
    const addresses = [...new Set([...chosen, ...linesOf(others)])];
    void onSave({ name, items: linesOf(items), repositories: forAll ? null : addresses });
  }

  return (
    <form onSubmit={save}>
      <label>
        <b>{texts.name}</b>
        <input required value={name} onChange={({ target }) => setName(target.value)} />
      </label>
      <label>
        <b>{texts.items}</b>
        <small>{texts.itemsHint}</small>
        <textarea required rows={4} value={items} onChange={({ target }) => setItems(target.value)} />
      </label>
      <fieldset>
        <legend>{texts.scope}</legend>
        <label>
          <input type="radio" checked={forAll} onChange={() => setForAll(true)} />
          {texts.all}
        </label>
        <label>
          <input type="radio" checked={!forAll} onChange={() => setForAll(false)} />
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
                    setChosen(target.checked ? [...rest, address] : rest);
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
              onChange={({ target }) => setOthers(target.value)}
            />
          </div>
        )}
      </fieldset>
      {isShared && <p className="small dim">{texts.ownCopy}</p>}
      <div className="choices">
        <button type="submit" className="main" disabled={!name.trim() || linesOf(items).length === 0}>
          {texts.save}
        </button>
        <button type="button" onClick={onCancel}>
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
