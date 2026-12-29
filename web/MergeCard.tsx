import { explain } from "../shared/problems.ts";
import type { MergeDecision, PullRequest } from "../shared/pullRequests.ts";
import { LETTERS, Option, OwnAnswer } from "./InquiryCard.tsx";
import { useTexts } from "./language.ts";
import { useUnfinished } from "./unfinished.ts";

type Props = {
  /** Where an answer in the user's own words stays */
  place: string;
  pullRequest: PullRequest;
  /** Whether the expert can go on. A conversation knows its model only a moment after the page is there */
  ready: boolean;
  onDecide: (decision: MergeDecision) => void;
  /** Has the expert go on with what the user has written. Returns whether it worked. */
  onAnswer: (question: string, answer: string) => Promise<boolean>;
};

/** Lets the user decide whether the app merges a pull request, and says so until it has. */
export function MergeCard({ place, pullRequest, ready, onDecide, onAnswer }: Props) {
  const all = useTexts();
  const { merge: texts, inquiry } = all;
  const own = useUnfinished(place, "");
  const { url, repository, number, title, checks, merge } = pullRequest;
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

  const question = texts.ask(name);
  const passed = checks === "passed";
  /** What nothing has checked, or what GitHub has refused, should be looked at first. */
  const isBest = checks !== null && !merge.problem;
  const best = <> <span className="best">{inquiry.recommended}</span></>;

  async function tell(answer: string) {
    if (await onAnswer(question, answer)) own.finish();
  }

  return (
    <section className="approval inquiry" aria-label={texts.label}>
      <div className="question">
        <h3>{question}</h3>
        {title && <p className="dim">{title}</p>}
        {merge.problem && <p className="notice error">{explain(all, merge.problem)}</p>}
        <ul className="options">
          <li>
            <Option letter={LETTERS[0]!} onAnswer={() => onDecide("merge")}>
              <b>{checks === "running" ? texts.later : texts.now}</b>
              {isBest && best}
              <small>{checks === "running" ? texts.byItself : passed ? texts.passed : texts.unchecked}</small>
            </Option>
          </li>
          <li>
            <a className="option" href={url} target="_blank" rel="noreferrer">
              <span className="letter" aria-hidden="true">
                {LETTERS[1]}
              </span>
              <span>
                <b>{texts.look}</b>
                {!isBest && best}
                <small>{texts.lookEffect}</small>
              </span>
            </a>
          </li>
          <li>
            <OwnAnswer
              letter={LETTERS[2]!}
              question={question}
              text={own.value}
              onChange={own.set}
              onAnswer={ready ? (answer) => void tell(answer) : undefined}
            />
          </li>
        </ul>
      </div>
      <div className="choices">
        <button type="button" className="plain" onClick={() => onDecide("leave")}>
          {texts.leave}
        </button>
      </div>
    </section>
  );
}
