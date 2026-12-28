import { plainLines, shortened } from "../shared/plainText.ts";
import type { Quote } from "../shared/inquiries.ts";
import { useTexts } from "./language.ts";
import type { Said } from "./replies.ts";

/** Enough to tell which words are meant. Whoever has said them knows the rest */
const QUOTE_LENGTH = 300;

/** What the next message replies to, and to whom it goes */
export type Replying = {
  said: Said;
  /** Whether it goes to the expert who has said it, and not to tsukibito */
  direct: boolean;
};

export function toQuote({ said: { text, name, request }, direct }: Replying): Quote {
  const quoted = shortened(plainLines(text).join("\n") || text, QUOTE_LENGTH);
  // tsukibito has to be told whose words they are.
  return request && !direct ? { text: quoted, from: name } : { text: quoted };
}

type Props = {
  replying: Replying;
  onChange: (replying: Replying) => void;
  onCancel: () => void;
};

/** Stands above the input while the user replies to something */
export function ReplyBar({ replying, onChange, onCancel }: Props) {
  const texts = useTexts().replies;
  const { said, direct } = replying;
  return (
    <div className="reply-bar">
      <blockquote>
        <b>{said.name}</b>
        {toQuote(replying).text}
      </blockquote>
      <button type="button" className="plain" onClick={onCancel}>
        {texts.cancel}
      </button>
      {said.request && (
        <p className="dim small">
          {direct ? texts.direct(said.name) : texts.toManager}{" "}
          <button type="button" className="plain" onClick={() => onChange({ said, direct: !direct })}>
            {direct ? texts.sendToManager : texts.sendDirectly(said.name)}
          </button>
        </p>
      )}
    </div>
  );
}
