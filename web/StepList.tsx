import type { ExpertRequest } from "../shared/chat.ts";
import { currentStep, type Steps } from "../shared/steps.ts";
import { useTexts } from "./language.ts";
import { StateMark } from "./State.tsx";

type Props = { steps: Steps; state: ExpertRequest["state"] };

/** The steps of a request, above its conversation. Once it is done, they are folded. */
export function StepList({ steps, state }: Props) {
  const texts = useTexts();
  const { name, number, count } = currentStep(steps);

  function markOf(index: number): ExpertRequest["state"] {
    if (index < steps.done) return "done";
    return index === steps.done && state !== "done" ? state : "queued";
  }

  return (
    <details className="steps" open={state !== "done"}>
      <summary>
        {texts.chats.steps(number, count)} <span>{name}</span>
      </summary>
      <ol>
        {steps.names.map((each, index) => {
          const mark = markOf(index);
          const isNext = mark === "queued";
          return (
            <li key={index} className={mark}>
              <StateMark state={mark} label={isNext ? texts.chats.stepAhead : undefined} />
              {each}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
