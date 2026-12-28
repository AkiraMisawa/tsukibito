import type { ExpertRequest } from "../shared/chat.ts";
import { currentStep, type Steps } from "../shared/steps.ts";
import { useTexts } from "./language.ts";
import { StateMark } from "./State.tsx";

type Props = { steps: Steps; state: ExpertRequest["state"] };

/** The steps of a request, above its conversation. Once it is done, they are folded. */
export function StepList({ steps, state }: Props) {
  const texts = useTexts();
  const { name, number, count } = currentStep(steps);
  return (
    <details className="steps" open={state !== "done"}>
      <summary>
        {texts.chats.steps(number, count)} <span>{name}</span>
      </summary>
      <StepItems steps={steps} state={state} />
    </details>
  );
}

type ItemsProps = Props & {
  /** The first step to show, from 0, and the one after the last */
  from?: number;
  to?: number;
};

export function StepItems({ steps, state, from = 0, to }: ItemsProps) {
  const { stepAhead } = useTexts().chats;

  function markOf(index: number): ExpertRequest["state"] {
    if (index < steps.done) return "done";
    return index === steps.done && state !== "done" ? state : "queued";
  }

  return (
    <ol>
      {steps.names.slice(from, to).map((each, at) => {
        const mark = markOf(from + at);
        return (
          <li key={from + at} className={mark}>
            <StateMark state={mark} label={mark === "queued" ? stepAhead : undefined} />
            {each}
          </li>
        );
      })}
    </ol>
  );
}
