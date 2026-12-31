import type { ReactNode } from "react";
import type { FileChange } from "../shared/chat.ts";
import { useTexts } from "./language.ts";
import type { SeenState } from "./useSeen.ts";

type Props = {
  file: Omit<FileChange, "content">;
  isWritten?: boolean;
  /** Shown if it is given */
  seen?: SeenState;
  /** At the end of the line */
  children?: ReactNode;
};

/** A file that is different: whether it is new or gone, its name, also before if it has moved, and how many lines */
export function FileLine({ file, isWritten = false, seen, children }: Props) {
  const texts = useTexts().changes;
  const { path, from } = file;
  const [folder, name] = split(path);
  const state = from ? "moved" : file.state;
  return (
    <>
      <span className="kind" role="img" aria-label={texts.states[state]} title={texts.states[state]}>
        {{ added: "A", changed: "M", deleted: "D", moved: "R" }[state]}
      </span>
      <span className="path" title={from ? `${path} ← ${from}` : path}>
        <b>{name}</b>
        {isWritten && <em> {texts.writing}</em>}
        {from && <small> ← {split(from)[0] === folder ? split(from)[1] : from}</small>} <small>{folder}</small>
      </span>
      <span className="line-end">
        {seen && <small className={seen}>{seen === "seen" ? texts.seen : texts.changedSince}</small>}
        {file.texts && <Lines of={[file]} />}
        {children}
      </span>
    </>
  );
}

/** The folder and the name of a file */
function split(path: string): [folder: string, name: string] {
  const end = path.lastIndexOf("/");
  return [path.slice(0, Math.max(end, 0)), path.slice(end + 1)];
}

/** How many lines are new in some files, and how many are gone */
export function Lines({ of }: { of: Pick<FileChange, "added" | "removed">[] }) {
  const texts = useTexts().changes;
  const count = (what: "added" | "removed") => of.reduce((total, file) => total + file[what], 0);
  return (
    <span className="line-counts">
      <span aria-label={texts.added(count("added"))}>+{count("added")}</span>{" "}
      <span aria-label={texts.removed(count("removed"))}>−{count("removed")}</span>
    </span>
  );
}
