import { lazy, Suspense } from "react";
import type { Inquiry, InquiryQuestion } from "../shared/inquiries.ts";
import { isEnter } from "./enter.ts";
import { useTexts } from "./language.ts";
import { useUnfinished } from "./unfinished.ts";

const PickGrid = lazy(() => import("./PickGrid.tsx"));

export const LETTERS = "ABCDEFG";

type Props = {
  /** Where the choices stay. Each inquiry needs its own */
  place: string;
  inquiry: Inquiry;
  onAnswer: (answers: string[]) => void;
  /** The user wants to know more before deciding. */
  onAsk: (question: string) => void;
  onClose: () => void;
};

/** What the user has chosen for a question. What is written counts instead of what is picked */
type Choice = { picked: string[]; written: string };

/** Lets the user decide something, with choices and in their own words. */
export function InquiryCard({ place, inquiry: { questions }, onAnswer, onAsk, onClose }: Props) {
  const texts = useTexts().inquiry;
  const { value: choices, set: setChoices } = useUnfinished(place, questions.map(recommended));
  const [first] = questions as [InquiryQuestion];
  const only = questions.length === 1;
  /** One press is enough to answer. */
  const quick = only && !first.columns;

  const change = (index: number, choice: Partial<Choice>) =>
    setChoices((all) => all.map((each, at) => (at === index ? { ...each, ...choice } : each)));
  const describe = ({ picked, written }: Choice) => written.trim() || picked.join(", ") || texts.none;

  function submitLabel(): string {
    if (!only) return texts.decideAll(questions.length);
    const { picked, written } = choices[0]!;
    return written.trim() ? texts.sendOwn : texts.takeRows(picked.length);
  }

  return (
    <section className="approval inquiry" aria-label={texts.label}>
      {questions.map((question, index) => {
        const choice = choices[index]!;
        const answer = quick ? (text: string) => onAnswer([text]) : undefined;
        const toggle = (label: string) => {
          const { picked } = choice;
          const others = picked.filter((each) => each !== label);
          change(index, { picked: others.length < picked.length ? others : [...picked, label] });
        };
        return (
          <div key={question.question} className="question">
            <h3>{only ? question.question : `${index + 1}. ${question.question}`}</h3>
            {question.columns && (
              <Suspense>
                <PickGrid question={question} picked={choice.picked} onToggle={toggle} />
              </Suspense>
            )}
            <ul className="options">
              {!question.columns &&
                question.options.map(({ label, effect, recommended }, at) => (
                  <li key={label}>
                    <Option
                      letter={LETTERS[at]!}
                      group={question.question}
                      picked={!choice.written.trim() && choice.picked.includes(label)}
                      onPick={answer ? undefined : () => change(index, { picked: [label], written: "" })}
                      onAnswer={answer && (() => answer(label))}
                    >
                      <b>{label}</b>
                      {recommended && <span className="best">{texts.recommended}</span>}
                      {effect && <small>{effect}</small>}
                    </Option>
                  </li>
                ))}
              <li>
                <OwnAnswer
                  letter={question.columns ? "…" : LETTERS[question.options.length]!}
                  question={question.question}
                  text={choice.written}
                  onChange={(written) => change(index, { written })}
                  onAnswer={answer}
                />
              </li>
            </ul>
            <p className="dim small">
              <b>{texts.reason}</b> {question.reason}
            </p>
          </div>
        );
      })}
      <div className="choices">
        {!quick && (
          <button type="button" className="main" onClick={() => onAnswer(choices.map(describe))}>
            {submitLabel()}
          </button>
        )}
        <button type="button" className="plain" onClick={() => onAsk(first.question)}>
          {texts.askFirst}
        </button>
        <button type="button" className="plain" onClick={onClose}>
          {texts.close}
        </button>
      </div>
    </section>
  );
}

function recommended({ options }: InquiryQuestion): Choice {
  return { picked: options.flatMap(({ label, recommended }) => (recommended ? label : [])), written: "" };
}

type OptionProps = {
  letter: string;
  /** Names the options that belong together, if one is chosen before the answer is sent */
  group?: string;
  picked?: boolean;
  onPick?: () => void;
  /** Set if picking it is the answer */
  onAnswer?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
};

export function Option({ letter, group, picked, onPick, onAnswer, disabled, children }: OptionProps) {
  const content = (
    <>
      <span className="letter" aria-hidden="true">
        {letter}
      </span>
      <span>{children}</span>
    </>
  );
  if (onAnswer) {
    return (
      <button type="button" className="option" disabled={disabled} onClick={onAnswer}>
        {content}
      </button>
    );
  }
  return (
    <label className={picked ? "option picked" : "option"}>
      <input type="radio" name={group} checked={picked} onChange={onPick} />
      {content}
    </label>
  );
}

type OwnAnswerProps = {
  letter: string;
  question: string;
  text: string;
  onChange: (text: string) => void;
  /** Set if it can be sent alone */
  onAnswer?: (text: string) => void;
};

/** An answer in the user's own words. It belongs to this question, whatever else goes on around it. */
export function OwnAnswer({ letter, question, text, onChange, onAnswer }: OwnAnswerProps) {
  const texts = useTexts().inquiry;
  const isWritten = text.trim() !== "";
  return (
    <div className={isWritten ? "option own picked" : "option own"}>
      <span className="letter" aria-hidden="true">
        {letter}
      </span>
      <input
        type="text"
        value={text}
        placeholder={texts.own}
        aria-label={texts.ownFor(question)}
        onChange={({ target }) => onChange(target.value)}
        onKeyDown={(event) => {
          if (isEnter(event) && isWritten) onAnswer?.(text.trim());
        }}
      />
      {onAnswer && isWritten && <SendAnswer label={texts.answer} onClick={() => onAnswer(text.trim())} />}
    </div>
  );
}

/** Sends what stands in the field beside it */
export function SendAnswer({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="icon main" aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true">
        <path d="M9 15V3M4 8l5-5 5 5" />
      </svg>
    </button>
  );
}
