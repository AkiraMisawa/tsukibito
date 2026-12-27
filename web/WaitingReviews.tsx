import { useEffect, useState } from "react";
import { explain, type Problem } from "../shared/problems.ts";
import type { ReviewRequests } from "../shared/reviews.ts";
import { changeAutomaticReviews, fetchReviewRequests, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";

type Props = {
  /** Changes when some may not wait any more */
  version: string;
  /** What the agent may use per day for those that it begins by itself */
  tokensPerDay?: number;
  /** Set if the agent can begin now */
  onBegin?: (url: string) => Promise<unknown>;
};

/** What others ask the user to review, and whether the review agent begins with it by itself */
export function WaitingReviews({ version, tokensPerDay, onBegin }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.review;
  const [found, setFound] = useState<ReviewRequests | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The address of the one that begins */
  const [begun, setBegun] = useState<string | null>(null);

  useEffect(() => {
    fetchReviewRequests().then(setFound, (error) => setProblem(toProblem(error)));
  }, [version]);

  async function change(automatic: boolean) {
    setProblem(null);
    try {
      await changeAutomaticReviews(automatic);
      setFound((now) => now && { ...now, automatic });
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  async function begin(url: string) {
    setBegun(url);
    await onBegin!(url);
    setBegun(null);
  }

  const { waiting = [], automatic = false, problems = [] } = found ?? {};
  const all = problem ? [problem, ...problems] : problems;
  return (
    <section className="waiting-reviews" aria-label={texts.waiting}>
      {waiting.length > 0 && <h2>{texts.waiting}</h2>}
      <ul role="list">
        {waiting.map(({ url, repository, number, title, author, again }) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noreferrer">
              {title}
            </a>
            <span className="dim">
              {texts.name(repository, number)} {texts.by(author)}
            </span>
            <button type="button" disabled={!onBegin || begun !== null} onClick={() => void begin(url)}>
              {again ? texts.again : texts.begin}
            </button>
          </li>
        ))}
      </ul>
      {all.map(({ code, detail }) => (
        <p key={`${code} ${detail}`} className="alert small">
          {explain(allTexts, { code, detail })}
        </p>
      ))}
      {found && (
        <div className="choice">
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={automatic}
            aria-label={texts.automatic}
            onClick={() => void change(!automatic)}
          />
          <span>
            {texts.automatic}
            {tokensPerDay !== undefined && <small>{texts.automaticHint(tokensPerDay)}</small>}
          </span>
        </div>
      )}
    </section>
  );
}
