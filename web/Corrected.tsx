import type { Correction } from "../shared/diagram.ts";
import { useLanguage, useTexts } from "./language.ts";
import type { About } from "./useAbout.ts";

/** What has become of words about diagrams: a small model has changed them, or is still at it */
export type Corrected = {
  text: string;
  about: About;
  /** null until it is done */
  correction: Correction | null;
  /** Set if all diagrams look like that from now on. Takes that back */
  forget?: () => Promise<void>;
  isUndone?: boolean;
};

type Props = {
  corrected: Corrected;
  /** Who gets the words if the user wants something else than that */
  receiver: string;
  onUndo: () => void;
  onPass: () => void;
};

/** What was changed as the user wanted, until they write again. It isn't part of the conversation */
export function CorrectedLine({ corrected: { correction, forget, isUndone }, receiver, onUndo, onPass }: Props) {
  const texts = useTexts().corrected;
  const language = useLanguage();
  if (!correction) {
    return (
      <p className="small dim" role="status">
        {texts.working}
      </p>
    );
  }
  return (
    <p className="corrected small" role="status">
      <span>
        {isUndone ? texts.undone : correction.said} {!isUndone && forget && `${texts.always} `}
        {!isUndone && <span className="dim">{texts.tokens(correction.tokens.toLocaleString(language))}</span>}
      </span>
      <button type="button" className="plain" onClick={isUndone ? onPass : onUndo}>
        {isUndone ? texts.pass(receiver) : texts.undo}
      </button>
    </p>
  );
}
