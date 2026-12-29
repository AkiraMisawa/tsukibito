import type { Improvement } from "../shared/improvements.ts";
import { answerImprovement } from "./api.ts";
import { formatDay } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { ProposalCard, type ProposalActions } from "./ProposalCard.tsx";

/** Proposes to have the app improved. */
export function ImprovementCard({ improvement, ...actions }: ProposalActions & { improvement: Improvement }) {
  const texts = useTexts().improvement;
  const language = useLanguage();
  const { id, wanted, programs, since } = improvement;
  const names = new Intl.ListFormat(language).format(programs);
  const title = wanted ? texts.wishes[wanted] : texts.works(names);
  const tried = wanted ? texts.tried[wanted] : texts.broken(names);
  return (
    <ProposalCard
      {...{ ...actions, title, question: texts.question, never: texts.never, hint: texts.hint }}
      happened={texts.happened(improvement, formatDay(since, language), tried)}
      text={texts.text({ ...improvement, title, names })}
      onAnswer={(said) => answerImprovement(id, said)}
    >
      <h4>{texts.why}</h4>
      <p>{texts.reason(improvement)}</p>
      <h4>{texts.what}</h4>
      <p>{texts.change}</p>
    </ProposalCard>
  );
}
