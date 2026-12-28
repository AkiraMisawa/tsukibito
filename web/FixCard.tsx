import { useState } from "react";
import { explain } from "../shared/problems.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { LETTERS, Option, OwnAnswer } from "./InquiryCard.tsx";
import { useTexts } from "./language.ts";
import { PullRequestLink } from "./Made.tsx";

type Props = {
  /** Those of one request that need work */
  pullRequests: PullRequest[];
  /** Who works on them */
  name: string;
  /** Where to see that work, if it isn't on the screen */
  work?: string;
  /** Whether the expert can go on. A conversation knows its model only a moment after the page is there */
  ready: boolean;
  /** Has the expert go on with them. */
  onFix: () => void;
  /** Has the expert go on with what the user has written. */
  onAnswer: (question: string, answer: string) => void;
  onLeave: () => void;
};

/** Lets the user decide what happens with failed checks, conflicts and comments. */
export function FixCard({ pullRequests, name, work, ready, onFix, onAnswer, onLeave }: Props) {
  const texts = useTexts();
  const { fix, inquiry } = texts;
  const [written, setWritten] = useState("");
  const question = fix.ask(pullRequests.map(({ repository, number }) => texts.review.name(repository, number)));
  const effects = [
    pullRequests.some(({ conflicts }) => conflicts) && fix.conflicts,
    pullRequests.some(({ checks }) => checks === "failed") && fix.failed,
    pullRequests.some(({ comments }) => comments > 0) && fix.comments,
    fix.result,
  ].filter((effect) => effect !== false);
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
              text={written}
              onChange={setWritten}
              onAnswer={ready ? (answer) => onAnswer(question, answer) : undefined}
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
        <button type="button" className="plain" onClick={onLeave}>
          {fix.leave}
        </button>
      </div>
    </section>
  );
}
