import { describeStep, type ShownJudged } from "../shared/permissions.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink } from "./place.ts";

/** What the automatic mode has let pass and skipped lately, in all conversations. Closed at first, because nobody has to look after it. */
export function JudgedList({ judged }: { judged: ShownJudged[] }) {
  const { permissions: texts, checks } = useTexts();
  const language = useLanguage();
  return (
    <details>
      <summary>
        {texts.judged} <span className="small">{checks.count(judged.length)}</span>
      </summary>
      <p className="dim small">{texts.judgedHint}</p>
      <ul>
        {judged.map(({ id, at, chatId, step, reason, stopped, title }) => {
          const { subject, content } = describeStep(step);
          return (
            <li key={id}>
              <time dateTime={at}>{formatMoment(at, language)}</time>
              <div>
                {stopped && (
                  <b className="small">
                    {stopped === "allowed" || stopped === "done" ? checks.allowedLater : texts.skipped}
                  </b>
                )}
                <code>{subject}</code>
                {content && !(step.kind === "tool" && step.readOnly) && <code className="dim">{content}</code>}
                <span className="small">{reason}</span>
                {title && <a href={chatLink(chatId)}>{title}</a>}
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
