import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import type { Term } from "../shared/glossary.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { addTerm, fetchGlossary, removeTerm, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";

const GlossaryGrid = lazy(() => import("./GlossaryGrid.tsx"));

/** The terms that voice input should know, with the way to add and remove some */
export function Glossary({ onError }: { onError: (error: unknown) => void }) {
  const allTexts = useTexts();
  const texts = allTexts.voice;
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [removed, setRemoved] = useState<Term | null>(null);
  const [write, setWrite] = useState("");
  const [heard, setHeard] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);

  const load = () => fetchGlossary().then(setTerms);
  useEffect(() => void load().catch(onError), []);

  async function add(event: FormEvent) {
    event.preventDefault();
    try {
      await addTerm({ write, heard: heard.trim() ? [heard] : [], origin: "own" });
      setWrite("");
      setHeard("");
      setProblem(null);
      setRemoved(null);
      await load();
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  const remove = useCallback((term: Term) => {
    removeTerm(term.write)
      .then(load)
      .then(() => setRemoved(term))
      .catch(onError);
  }, []);

  async function undo(term: Term) {
    await addTerm(term);
    setRemoved(null);
    await load();
  }

  if (!terms) return null;
  return (
    <section className="glossary" aria-label={texts.glossary}>
      <h3>{texts.glossary}</h3>
      <p className="dim">{texts.glossaryHint}</p>
      {removed && (
        <p className="notice choice" role="status">
          <span>
            {texts.removed(removed.write)} {removed.sources.length > 0 && texts.staysAway}
          </span>
          <button type="button" className="plain" onClick={() => void undo(removed).catch(onError)}>
            {texts.undo}
          </button>
        </p>
      )}
      {terms.length === 0 ? (
        <p className="dim">{texts.noTerms}</p>
      ) : (
        <Suspense>
          <GlossaryGrid terms={terms} onRemove={remove} />
        </Suspense>
      )}
      <form onSubmit={(event) => void add(event)}>
        <label>
          {texts.write}
          <input
            type="text"
            required
            value={write}
            placeholder={texts.writeExample}
            onChange={({ target }) => setWrite(target.value)}
          />
        </label>
        <label>
          {texts.heard}
          <input
            type="text"
            value={heard}
            placeholder={texts.heardExample}
            onChange={({ target }) => setHeard(target.value)}
          />
        </label>
        <button type="submit">{texts.addTerm}</button>
      </form>
      {problem && (
        <p className="alert" role="alert">
          {explain(allTexts, problem)}
        </p>
      )}
      <p className="small dim">{texts.glossaryLimit}</p>
    </section>
  );
}
