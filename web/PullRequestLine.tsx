import { useState } from "react";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import type { PullRequest } from "../shared/pullRequests.ts";
import { useTexts } from "./language.ts";

type Props = {
  pullRequest: PullRequest;
  /** Who works on it */
  name: string;
  /** Has the expert go on with it. Not set while that is not possible */
  onFix?: () => Promise<unknown>;
};

/** How a pull request stands, above the input of its request */
export function PullRequestLine({ pullRequest, name, onFix }: Props) {
  const texts = useTexts();
  const [asking, setAsking] = useState(false);
  const { url, number, needsWork, problem } = pullRequest;

  async function fix() {
    setAsking(true);
    await onFix!();
    setAsking(false);
  }

  return (
    <div className={needsWork ? "pull-request needy" : "pull-request"}>
      <p>
        <a href={url} target="_blank" rel="noreferrer">
          {texts.pullRequest.name(number)}
        </a>{" "}
        {describeStanding(pullRequest, texts)}
        {problem && <small className="dim">{texts.pullRequest.problem(explain(texts, problem))}</small>}
      </p>
      {needsWork && onFix && (
        <button type="button" disabled={asking} onClick={() => void fix()}>
          {texts.pullRequest.fix(name)}
        </button>
      )}
    </div>
  );
}

/** What the user has to know about a pull request, in a few words */
export function describeStanding(pullRequest: PullRequest, { pullRequest: texts, merge: { planned } }: Texts): string {
  const { state, checks, failed, comments, approved, conflicts, merge } = pullRequest;
  if (state !== "open") return texts[state];
  return [
    checks === "failed" ? texts.failed(failed) : checks && texts[checks],
    comments > 0 && texts.comments(comments),
    approved && texts.approved,
    conflicts && texts.conflicts,
    merge.waitsFor && planned,
  ]
    .filter(Boolean)
    .join(" · ") || texts.open;
}
