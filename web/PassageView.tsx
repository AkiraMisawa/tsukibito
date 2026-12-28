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
};

/** Set where the user can rewrite a text */
export const RewrittenContext = createContext<Rewritten | null>(null);

/** For `NoteText` */
export const withRewriting = (passage: Passage, content: ReactNode) => (
  <PassageView passage={passage}>{content}</PassageView>
);

/** A passage that the user can rewrite in its place */
function PassageView({ passage, children }: { passage: Passage; children: ReactNode }) {
  const { rewrite } = useTexts().memoryPart;
  const { text, label, writing, onBegin, onSave, onCancel } = useContext(RewrittenContext)!;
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
        <button type="button" onClick={() => onBegin(passage)}>
          {rewrite}
        </button>
      )}
    </div>
  );
}
