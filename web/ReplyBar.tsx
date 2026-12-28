import { shortened } from "../shared/plainText.ts";
import type { Quote } from "../shared/inquiries.ts";
import { useTexts } from "./language.ts";
import { quoted, readable, type Said } from "./replies.ts";

/** Enough to tell which words are meant. Whoever has said them knows the rest */
const QUOTE_LENGTH = 300;

/** What the next message replies to, and to whom it goes */
export type Replying = {
  said: Said;
  /** Whether it goes to the expert who has said it, and not to tsukibito */
  direct: boolean;
};

export function toQuote({ said: { text, name, request, file }, direct }: Replying): Quote {
  // Whoever corrects a file has to find the place, so nothing is taken away there.
  if (file) return { text: shortened(text, QUOTE_LENGTH), from: file.path };
  const quote = { text: shortened(readable(text), QUOTE_LENGTH) };
  // tsukibito has to be told whose words they are.
  return request && !direct ? { ...quote, from: name } : quote;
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
        <b>{said.file?.title ?? said.name}</b>
        {quoted(toQuote(replying))}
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
