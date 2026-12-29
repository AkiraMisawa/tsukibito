import { explain } from "../shared/problems.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { LETTERS, Option, OwnAnswer } from "./InquiryCard.tsx";
import { useTexts } from "./language.ts";
import { PullRequestLink } from "./Made.tsx";
import { useUnfinished } from "./unfinished.ts";

type Props = {
  /** Where an answer in the user's own words stays */
  place: string;
  /** Those of one request that need work */
  pullRequests: PullRequest[];
  /** Who works on them */
  name: string;
  /** Whether the expert can go on. A conversation knows its model only a moment after the page is there */
  ready: boolean;
  /** Has the expert go on with them. */
  onFix: () => void;
  /** Has the expert go on with what the user has written. Returns whether it worked. */
  onAnswer: (question: string, answer: string) => Promise<boolean>;
  onLeave: () => void;
};

/** Lets the user decide what happens with failed checks, conflicts and comments. */
export function FixCard({ place, pullRequests, name, ready, onFix, onAnswer, onLeave }: Props) {
  const texts = useTexts();
  const { fix, inquiry } = texts;
  const own = useUnfinished(place, "");
  const question = fix.ask(pullRequests.map(({ repository, number }) => texts.review.name(repository, number)));
  const effects = [
    pullRequests.some(({ conflicts }) => conflicts) && fix.conflicts,
    pullRequests.some(({ checks }) => checks === "failed") && fix.failed,
    pullRequests.some(({ comments }) => comments > 0) && fix.comments,
    fix.result,
  ].filter((effect) => effect !== false);

  async function tell(answer: string) {
    if (await onAnswer(question, answer)) own.finish();
  }

  return (
    <section className="approval inquiry" aria-label={fix.label}>
      <div className="question">
        <h3>{question}</h3>
        <ul className="made-list">
          {pullRequests.map((each) => (
            <li key={each.url}>
              <PullRequestLink pullRequest={each} withTitle />
              {each.problem && (
                <p className="notice error">{texts.pullRequest.problem(explain(texts, each.problem))}</p>
              )}
            </li>
          ))}
        </ul>
        <ul className="options">
          <li>
            <Option letter={LETTERS[0]!} disabled={!ready} onAnswer={onFix}>
              <b>{texts.pullRequest.fix(name)}</b> <span className="best">{inquiry.recommended}</span>
              {effects.map((effect) => (
                <small key={effect}>{effect}</small>
              ))}
            </Option>
          </li>
          <li>
            <OwnAnswer
              letter={LETTERS[1]!}
              question={question}
              text={own.value}
              onChange={own.set}
              onAnswer={ready ? (answer) => void tell(answer) : undefined}
            />
          </li>
        </ul>
      </div>
      <div className="choices">
        <button type="button" className="plain" onClick={onLeave}>
          {fix.leave}
        </button>
      </div>
    </section>
  );
}
