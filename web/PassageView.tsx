import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { useTexts } from "./language.ts";
import { replacePassage, type Passage } from "./passages.ts";
import { Rewriting } from "./Rewriting.tsx";

type Rewritten = Omit<ComponentProps<typeof Rewriting>, "required"> & {
  /** What the user is rewriting. "all" is the whole text */
  writing: Passage | "all" | null;
  onBegin: (passage: Passage) => void;
  /** Adds some of the text to the next message. Not set where there is none */
  onAdd?: (text: string) => void;
};

/** Set where the user can rewrite a text. `text` and what is saved are the whole of it */
export const RewrittenContext = createContext<Rewritten | null>(null);

/** For `NoteText` */
export const withRewriting = (passage: Passage, content: ReactNode) => (
  <PassageView passage={passage}>{content}</PassageView>
);

/** A passage that the user can rewrite in its place, or add to a message */
function PassageView({ passage, children }: { passage: Passage; children: ReactNode }) {
  const texts = useTexts();
  const { writing, onBegin, onAdd, ...rewriting } = useContext(RewrittenContext)!;
  const { text, onSave } = rewriting;
  const { start, end } = passage;

  if (writing !== "all" && writing?.start === start) {
    return (
      <Rewriting
        {...rewriting}
        text={text.slice(start, end)}
        required={!replacePassage(text, passage, "").trim()}
        onSave={(content) => onSave(replacePassage(text, passage, content))}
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
