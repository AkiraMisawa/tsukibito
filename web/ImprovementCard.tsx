import { useState } from "react";
import type { Improvement, ImprovementAnswer } from "../shared/improvements.ts";
import { answerImprovement } from "./api.ts";
import { formatDay } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";

type Props = { improvement: Improvement; onChange: () => Promise<void>; onError: (error: unknown) => void };

/** Proposes to have the app improved. The expert gets exactly the text that the user sees here. */
export function ImprovementCard({ improvement, onChange, onError }: Props) {
  const texts = useTexts().improvement;
  const language = useLanguage();
  const [isSent, setIsSent] = useState(false);
  const { id, wanted, programs } = improvement;
  const names = new Intl.ListFormat(language).format(programs);
  const title = wanted ? texts.wishes[wanted] : texts.works(names);
  const tried = wanted ? texts.tried[wanted] : texts.broken(names);
  const text = texts.text({ ...improvement, title, names });

  async function answer(answer: ImprovementAnswer) {
    setIsSent(true);
    try {
      await answerImprovement(id, { answer, title, text });
      await onChange();
    } catch (error) {
      setIsSent(false);
      onError(error);
    }
  }

  const choose = (choice: ImprovementAnswer, className?: string) => (
    <button type="button" className={className} disabled={isSent} onClick={() => void answer(choice)}>
      {texts[choice]}
    </button>
  );
  return (
    <section className="approval" aria-label={title}>
      <h3>{texts.question}</h3>
      <p>{texts.happened(improvement, formatDay(improvement.since, language), tried)}</p>
      <h4>{texts.why}</h4>
      <p>{texts.reason(improvement)}</p>
      <h4>{texts.what}</h4>
      <p>{texts.change}</p>
      <h4>{texts.content}</h4>
      <pre className="content">{text}</pre>
      <div className="choices">
        {choose("ask", "main")}
        {choose("later")}
        {choose("never")}
      </div>
      <p className="dim small">{texts.hint}</p>
    </section>
  );
}
