import { useEffect, useState, type Ref } from "react";
import type { ExpertRequest } from "../shared/chat.ts";
import { areDone, currentStep, type Steps } from "../shared/steps.ts";
import { useTexts } from "./language.ts";
import { StateMark } from "./State.tsx";

type Props = {
  steps: Steps;
  /** Of the work. "queued" if others have taken the place of these steps */
  state: ExpertRequest["state"];
};

type ListProps = Props & {
  /** The first step to show, from 0, and the one after the last */
  from?: number;
  to?: number;
};

type BoxProps = Props & { ref?: Ref<HTMLElement> };

/** All of the steps, in the conversation */
export function StepBox({ steps, state, ref }: BoxProps) {
  const { number, count } = currentStep(steps);
  const title = useTexts().chats.steps(number, count);
  return (
    <section ref={ref} className="step-box" aria-label={title}>
      <p className="dim small">{title}</p>
      <StepList steps={steps} state={state} />
    </section>
  );
}

export function StepList({ steps, state, from = 0, to }: ListProps) {
  const { stepAhead } = useTexts().chats;

  function markOf(index: number): ExpertRequest["state"] {
    if (index < steps.done) return "done";
    return index === steps.done && state !== "done" ? state : "queued";
  }

  return (
    <ol className="steps">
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

type LineProps = Props & {
  /** Shows the steps in the conversation */
  list: HTMLElement | null;
};

/** The step that the work is at, above the input while the list is out of view. A click leads to the list. */
export function StepLine({ list, steps, state }: LineProps) {
  const texts = useTexts().chats;
  const isInView = useInView(list);
  if (isInView || state === "done" || areDone(steps)) return null;
  const { name, number, count } = currentStep(steps);
  return (
    <button type="button" className="step-line" onClick={() => list!.scrollIntoView({ block: "center" })}>
      <StateMark state={state} />
      <span>{name}</span>
      <small>{texts.steps(number, count)}</small>
    </button>
  );
}

/** Whether any of it is in view in the conversation. Also true until that is known */
function useInView(part: HTMLElement | null): boolean {
  const [isInView, setInView] = useState(true);
  useEffect(() => {
    if (!part) return;
    const root = part.closest(".messages");
    const observer = new IntersectionObserver((changes) => setInView(changes.at(-1)!.isIntersecting), { root });
    observer.observe(part);
    return () => {
      observer.disconnect();
      setInView(true);
    };
  }, [part]);
  return isInView;
}
