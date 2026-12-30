import { useState } from "react";
import type { LinesPart } from "../shared/inquiries.ts";
import type { LineNote } from "../shared/lineNotes.ts";
import type { Part } from "./parts.ts";
import type { useAbout } from "./useAbout.ts";

/** A note as the pane shows it */
export type ShownNote = {
  id: string;
  /** The file, with the name of the repository in front of its path */
  key: string;
  /** What it is about, as it was when the user wrote it */
  lines: Pick<LinesPart, "lines" | "gone" | "text">;
  text: string;
  /** Not set until the user has sent it */
  sent?: LineNote;
};

/**
 * What the user says about lines of a change. Until it is sent, it is a part of the message that they
 * write, so that it goes along with that and stays as long as that does.
 */
export function useNotes({ about, write }: Pick<ReturnType<typeof useAbout>, "about" | "write">, sent: LineNote[]) {
  /** The one that is being written, with the text that it had before, and what it says now */
  const [open, setOpen] = useState<{ part: Part; text: string } | null>(null);
  const drafts = about.parts.filter(({ note }) => note);
  const isDraft = drafts.some(({ note }) => note!.id === open?.part.note!.id);
  // One with a text that isn't there any more has been sent, or the user has taken it out of the message.
  const writing = open && (isDraft || !open.text.trim()) ? open : null;
  const shown = writing && !isDraft ? [...drafts, writing.part] : drafts;

  const say = (part: Part, text: string) => write({ ...part, note: { ...part.note!, text } });

  return {
    all: [
      ...sent.map((note): ShownNote => ({ id: String(note.id), key: note.change, lines: note, text: note.note, sent: note })),
      ...shown.map(({ file, lines, gone, text, note }): ShownNote => {
        return { id: note!.id, key: file.path, lines: { lines: lines!, ...(gone && { gone }), text }, text: note!.text };
      }),
    ],
    writing: writing?.part.note!.id,
    begin: (part: Part) => setOpen({ part: { ...part, note: { id: crypto.randomUUID(), text: "" } }, text: "" }),
    edit(id: string) {
      const part = drafts.find(({ note }) => note!.id === id)!;
      setOpen({ part, text: part.note!.text });
    },
    change(text: string) {
      setOpen({ ...open!, text });
      say(open!.part, text);
    },
    /** Returns the lines if the user says nothing about them. */
    keep(): Part | null {
      setOpen(null);
      const { note: _, ...lines } = open!.part;
      return open!.text.trim() ? null : lines;
    },
    /** Leaves it as it was before. */
    cancel() {
      setOpen(null);
      write(open!.part);
    },
    drop: (id: string) => say(drafts.find(({ note }) => note!.id === id)!, ""),
  };
}
