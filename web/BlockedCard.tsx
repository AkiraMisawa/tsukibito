import type { Blocked, Way } from "../shared/conditions.ts";
import { LETTERS, Option, OwnAnswer } from "./InquiryCard.tsx";
import { useTexts } from "./language.ts";
import { Said } from "./Said.tsx";
import { useUnfinished } from "./unfinished.ts";

type Props = {
  /** Where the answer stays that the user is writing. Each card needs its own */
  place: string;
  blocked: Blocked;
  /** Says it in the language of the user, and what it means unless they have written it themselves */
  onAnswer: (text: string, way?: Way) => void;
  /** Shows the condition where the user can look themselves: beside the conversation, or in that of the request */
  look: { onOpen: (condition: string) => void } | { href: string };
  /** The user wants to know more before deciding. */
  onAsk: (about: string) => void;
  onClose: () => void;
};

/** Work isn't done, because nobody has seen whether some conditions hold. The user decides how it goes on. */
export function BlockedCard({ place, blocked, onAnswer, look, onAsk, onClose }: Props) {
  const all = useTexts();
  const { blocked: texts, inquiry } = all;
  const { conditions, why, tried, needs } = blocked;
  const own = useUnfinished(place, "");
  const best = <span className="best">{inquiry.recommended}</span>;
  const lookText = (
    <>
      <b>{texts.look}</b>
      {!needs && best}
      <small>{"href" in look ? texts.lookThere : texts.lookEffect}</small>
    </>
  );
  /** What is missing comes first, since the work can then be done as it was meant. */
  const from = needs ? 1 : 0;

  return (
    <section className="approval inquiry" aria-label={inquiry.label}>
      <div className="question">
        <h3>{texts.title}</h3>
        <div className="notice">
          <strong>{texts.notDone}</strong>
          <p>{texts.noEvidence}</p>
          <ul>
            {conditions.map(({ id, what }) => (
              <li key={id}>{what}</li>
            ))}
          </ul>
        </div>
        <Said text={why} />
        <h4>{texts.tried}</h4>
        <ul className="tried">
          {tried.map((each) => (
            <li key={each}>{each}</li>
          ))}
        </ul>
        <ul className="options">
          {needs && (
            <li>
              <Option letter={LETTERS[0]!} onAnswer={() => onAnswer(texts.allow[needs.kind](needs.target), "allow")}>
                <b>{texts.allow[needs.kind](needs.target)}</b>
                {best}
                <small>{texts.allowEffect}</small>
              </Option>
            </li>
          )}
          <li>
            {"href" in look ? (
              <a className="option" href={look.href}>
                <span className="letter" aria-hidden="true">
                  {LETTERS[from]}
                </span>
                <span>{lookText}</span>
              </a>
            ) : (
              <Option letter={LETTERS[from]!} onAnswer={() => look.onOpen(conditions[0]!.id)}>
                {lookText}
              </Option>
            )}
          </li>
          <li>
            <Option letter={LETTERS[from + 1]!} onAnswer={() => onAnswer(texts.drop(conditions.length), "drop")}>
              <b>{texts.drop(conditions.length)}</b>
              <small>{texts.dropEffect}</small>
            </Option>
          </li>
          <li>
            <OwnAnswer
              letter={LETTERS[from + 2]!}
              question={texts.title}
              text={own.value}
              onChange={own.set}
              onAnswer={(text) => onAnswer(text)}
            />
          </li>
        </ul>
      </div>
      <div className="choices">
        <button type="button" className="plain" onClick={() => onAsk(conditions.map(({ what }) => what).join("\n"))}>
          {inquiry.askFirst}
        </button>
        <button type="button" className="plain" onClick={onClose}>
          {inquiry.close}
        </button>
      </div>
    </section>
  );
}
