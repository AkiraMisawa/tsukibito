import { useState } from "react";
import { targetOf, toolTarget, type AlwaysAsked, type ShownJudged, type Target } from "../shared/permissions.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink } from "./place.ts";

/** How many entries show at first */
const FEW = 5;

type Props = {
  judged: ShownJudged[];
  /** Whether the user could still allow this for good */
  mayAllow: (target: Target) => boolean;
  /** Whether the user could still have the app always ask about the tool */
  mayAsk: (step: ShownJudged["step"]) => boolean;
  onAllow: (target: Target) => void;
  onAsk: (asked: AlwaysAsked) => void;
};

/** What the judge has let pass and stopped lately */
export function JudgedList({ judged, mayAllow, mayAsk, onAllow, onAsk }: Props) {
  const texts = useTexts().permissions;
  const language = useLanguage();
  const [showsAll, setShowsAll] = useState(false);
  return (
    <>
      <h3>{texts.judged}</h3>
      <p className="dim small">{texts.judgedHint}</p>
      {judged.length === 0 && <p className="dim">{texts.noneJudged}</p>}
      <ul>
        {(showsAll ? judged : judged.slice(0, FEW)).map(({ id, at, chatId, step, reason, stopped, title }) => {
          const target = targetOf(step);
          return (
            <li key={id}>
              <time dateTime={at}>{formatMoment(at, language)}</time>
              <div>
                {stopped && (
                  <b className="small">{stopped === "allowed" || stopped === "done" ? texts.allowedLater : texts.stopped}</b>
                )}
                <code>{step.kind === "page" ? step.url : `${step.server} / ${step.tool}`}</code>
                {step.kind === "tool" && !step.readOnly && <code className="dim">{step.input}</code>}
                <span className="small">{reason}</span>
                {title && <a href={chatLink(chatId)}>{title}</a>}
              </div>
              <div>
                {target && mayAllow(target) && (
                  <button type="button" aria-label={texts.allowAlwaysOf(target.target)} onClick={() => onAllow(target)}>
                    {texts.allowAlways}
                  </button>
                )}
                {step.kind === "tool" && mayAsk(step) && (
                  <button
                    type="button"
                    aria-label={texts.askOf(`${step.server} / ${step.tool}`)}
                    onClick={() => onAsk({ kind: "tool", target: toolTarget(step) })}
                  >
                    {texts.ask}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!showsAll && judged.length > FEW && (
        <button type="button" className="plain" onClick={() => setShowsAll(true)}>
          {texts.allJudged(judged.length)}
        </button>
      )}
    </>
  );
}
