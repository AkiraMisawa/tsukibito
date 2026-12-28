import { useState } from "react";
import { explain } from "../shared/problems.ts";
import type { MergeDecision, PullRequest } from "../shared/pullRequests.ts";
import { LETTERS, Option, OwnAnswer } from "./InquiryCard.tsx";
import { useTexts } from "./language.ts";

type Props = {
  pullRequest: PullRequest;
  /** Where to see the work behind it, if that isn't on the screen */
  work?: string;
  onDecide: (decision: MergeDecision) => void;
  /** Has the expert go on with what the user has written. */
  onAnswer: (question: string, answer: string) => void;
};

/** Lets the user decide whether the app merges a pull request, and says so until it has. */
export function MergeCard({ pullRequest, work, onDecide, onAnswer }: Props) {
  const all = useTexts();
  const { merge: texts, inquiry } = all;
  const [written, setWritten] = useState("");
  const { url, repository, number, title, checks, conflicts, merge } = pullRequest;
  const name = all.review.name(repository, number);

  if (merge.waitsFor) {
    return (
      <p>
        {texts.waitsFor[merge.waitsFor](name)}{" "}
        <button type="button" className="plain" onClick={() => onDecide("undo")}>
          {texts.undo}
        </button>
      </p>
    );
  }

  const question = conflicts ? texts.conflicts(name) : texts.ask(name);
  const passed = checks === "passed";
  /** What nothing has checked, or what GitHub has refused, should be looked at first. */
  const isBest = checks !== null && !merge.problem && !conflicts;
  const [forLook, forOwn] = conflicts ? LETTERS : LETTERS.slice(1);
  const best = <> <span className="best">{inquiry.recommended}</span></>;
  return (
    <section className="approval inquiry" aria-label={texts.label}>
      <div className="question">
        <h3>{question}</h3>
        {title && <p className="dim">{title}</p>}
        {conflicts && <p>{texts.blocked}</p>}
        {merge.problem && !conflicts && <p className="notice error">{explain(all, merge.problem)}</p>}
        <ul className="options">
          {!conflicts && (
            <li>
              <Option letter={LETTERS[0]!} onAnswer={() => onDecide("merge")}>
                <b>{checks === "running" ? texts.later : texts.now}</b>
                {isBest && best}
                <small>{checks === "running" ? texts.byItself : passed ? texts.passed : texts.unchecked}</small>
              </Option>
            </li>
          )}
          <li>
            <a className="option" href={url} target="_blank" rel="noreferrer">
              <span className="letter" aria-hidden="true">
                {forLook}
              </span>
              <span>
                <b>{conflicts ? texts.resolve : texts.look}</b>
                {!isBest && best}
                <small>{conflicts ? texts.resolveEffect : texts.lookEffect}</small>
              </span>
            </a>
          </li>
          <li>
            <OwnAnswer
              letter={forOwn!}
              question={question}
              text={written}
              onChange={setWritten}
              onAnswer={(answer) => onAnswer(question, answer)}
            />
          </li>
        </ul>
      </div>
      <div className="choices">
        {work && (
          <a className="plain" href={work}>
            {inquiry.seeWork}
          </a>
        )}
        <button type="button" className="plain" onClick={() => onDecide("leave")}>
          {texts.leave}
        </button>
      </div>
    </section>
  );
}
