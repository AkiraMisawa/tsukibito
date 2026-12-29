import type { Checkup } from "../shared/checkups.ts";
import { answerCheckup } from "./api.ts";
import { useTexts } from "./language.ts";
import { ProposalCard, type ProposalActions } from "./ProposalCard.tsx";

/** Proposes to look at the verification of a repository again. */
export function CheckupCard({ checkup, ...actions }: ProposalActions & { checkup: Checkup }) {
  const texts = useTexts().checkup;
  const { place, name, reasons } = checkup;
  return (
    <ProposalCard
      {...{ ...actions, question: texts.question(name), never: texts.never, hint: texts.hint }}
      title={texts.title(name)}
      happened={texts.happened(name)}
      text={texts.text(name, reasons.map(texts.reason))}
      onAnswer={(said) => answerCheckup(place, said)}
    >
      <h4>{texts.noticed}</h4>
      <ul>
        {reasons.map((reason) => (
          <li key={reason.kind}>
            {texts.reason(reason)}
            <p className="dim small">{texts.meaning[reason.kind]}</p>
          </li>
        ))}
      </ul>
      <h4>{texts.what}</h4>
      <p>{texts.change(name)}</p>
    </ProposalCard>
  );
}
