import { createContext, useContext, type ReactNode } from "react";
import { useTexts } from "./language.ts";
import { replacePassage, type Passage } from "./passages.ts";
import { Rewriting } from "./Rewriting.tsx";

type Rewritten = {
  /** The whole text */
  text: string;
  label: string;
  /** What the user is rewriting. "all" is the whole text */
  writing: Passage | "all" | null;
  onBegin: (passage: Passage) => void;
  /** Gets the whole text. */
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
  /** Adds some of the text to the next message. Not set where there is none */
  onAdd?: (text: string) => void;
};

/** Set where the user can rewrite a text */
export const RewrittenContext = createContext<Rewritten | null>(null);

/** For `NoteText` */
export const withRewriting = (passage: Passage, content: ReactNode) => (
  <PassageView passage={passage}>{content}</PassageView>
);

/** A passage that the user can rewrite in its place, or add to a message */
function PassageView({ passage, children }: { passage: Passage; children: ReactNode }) {
  const texts = useTexts();
  const { text, label, writing, onBegin, onSave, onCancel, onAdd } = useContext(RewrittenContext)!;
  const { start, end } = passage;

  if (writing !== "all" && writing?.start === start) {
    return (
      <Rewriting
        label={label}
        text={text.slice(start, end)}
        required={!replacePassage(text, passage, "").trim()}
        onSave={(content) => onSave(replacePassage(text, passage, content))}
        onCancel={onCancel}
      />
    );
  }
  return (
    <div className="passage">
      {children}
      {!writing && (
        <div className="passage-tools">
          {onAdd && (
            <button type="button" onClick={() => onAdd(text.slice(start, end))}>
              {texts.parts.add}
            </button>
          )}
          <button type="button" onClick={() => onBegin(passage)}>
            {texts.memoryPart.rewrite}
          </button>
        </div>
      )}
    </div>
  );
}
