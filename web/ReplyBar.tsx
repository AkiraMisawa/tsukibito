import type { ReactNode } from "react";
import { plainLines, shortened } from "../shared/plainText.ts";
import type { Quote } from "../shared/inquiries.ts";
import { useTexts } from "./language.ts";
import type { Said } from "./replies.ts";

/** Enough to tell which words are meant. Whoever has said them knows the rest */
const QUOTE_LENGTH = 300;

export function toQuote({ text, name, request, isFormer }: Said, direct: boolean): Quote {
  const quoted = shortened(plainLines(text).join("\n") || text, QUOTE_LENGTH);
  // Whoever hasn't said them has to be told whose words they are.
  return isFormer || (request && !direct) ? { text: quoted, from: name } : { text: quoted };
}

type Props = {
  said: Said;
  onCancel: () => void;
  /** Who gets the message */
  children: ReactNode;
};

/** Stands above the input while the user replies to something */
export function ReplyBar({ said, onCancel, children }: Props) {
  const texts = useTexts().replies;
  return (
    <div className="reply-bar">
      <blockquote>
        <b>{said.name}</b>
        {toQuote(said, true).text}
      </blockquote>
      <button type="button" className="plain" onClick={onCancel}>
        {texts.cancel}
      </button>
      {children}
    </div>
  );
}

type ReceiverProps = {
  /** The name of the expert who can get it straight */
  name: string;
  direct: boolean;
  /** Whether the app tries first to do itself what the message says */
  corrects?: boolean;
  onChange: (direct: boolean) => void;
};

/** Says who gets the message, and lets the user choose */
export function Receiver({ name, direct, corrects = false, onChange }: ReceiverProps) {
  const texts = useTexts().replies;
  return (
    <p className="receiver dim small">
      {corrects ? texts.corrects(direct ? name : null) : direct ? texts.direct(name) : texts.toManager}{" "}
      <button type="button" className="plain" onClick={() => onChange(!direct)}>
        {direct ? texts.sendToManager : texts.sendDirectly(name)}
      </button>
    </p>
  );
}
