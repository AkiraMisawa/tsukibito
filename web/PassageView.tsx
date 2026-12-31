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
  const { writing } = useContext(RewrittenContext)!;
  if (writing !== "all" && writing?.start === passage.start) return <PassageField passage={passage} />;
  return (
    <div className="passage">
      {children}
      <PassageTools passage={passage} />
    </div>
  );
}

/** Where the user writes a passage anew */
export function PassageField({ passage }: { passage: Passage }) {
  const { writing: _, onBegin: _begin, onAdd: _add, ...rewriting } = useContext(RewrittenContext)!;
  const { text, onSave } = rewriting;
  return (
    <Rewriting
      {...rewriting}
      text={text.slice(passage.start, passage.end)}
      required={!replacePassage(text, passage, "").trim()}
      onSave={(content) => onSave(replacePassage(text, passage, content))}
    />
  );
}

/** What the user can do with a passage. Nothing while they rewrite one */
export function PassageTools({ passage }: { passage: Passage }) {
  const texts = useTexts();
  const { writing, onBegin, onAdd, text } = useContext(RewrittenContext)!;
  if (writing) return null;
  return (
    <div className="passage-tools">
      {onAdd && (
        <button type="button" onClick={() => onAdd(text.slice(passage.start, passage.end))}>
          {texts.parts.add}
        </button>
      )}
      <button type="button" onClick={() => onBegin(passage)}>
        {texts.memoryPart.rewrite}
      </button>
    </div>
  );
}
