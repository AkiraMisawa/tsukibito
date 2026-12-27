import { useMemo } from "react";
import { Difference } from "./ChangeView.tsx";
import { compareLines, compareMarkdown } from "./difference.ts";
import { useTexts } from "./language.ts";
import { NoteText } from "./NoteText.tsx";

type Props = {
  file: string;
  before: string;
  after: string;
  linkTo: (file: string) => string;
};

/** What differs between two versions of a file. Markdown stays readable as a text. */
export default function FileDifference({ file, before, after, linkTo }: Props) {
  return /\.md$/i.test(file) ? (
    <TextDifference file={file} before={before} after={after} linkTo={linkTo} />
  ) : (
    <LineDifference before={before} after={after} />
  );
}

function TextDifference({ file, before, after, linkTo }: Props) {
  const parts = useMemo(() => compareMarkdown(before, after), [before, after]);
  return parts.map(({ kind, text }, index) => (
    <div key={index} className={`assistant ${kind === "same" ? "" : `part ${kind}`}`}>
      <NoteText text={text} file={file} linkTo={linkTo} marked />
    </div>
  ));
}

function LineDifference({ before, after }: Pick<Props, "before" | "after">) {
  const texts = useTexts().change;
  const lines = useMemo(() => compareLines(before, after), [before, after]);
  return lines === null ? <p className="dim">{texts.tooLong}</p> : <Difference text={lines} />;
}
