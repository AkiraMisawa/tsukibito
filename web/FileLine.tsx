import type { FileChange } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

type Props = {
  file: Omit<FileChange, "content">;
  isWritten?: boolean;
};

/** A file that is different: whether it is new or gone, its name, and how many lines */
export function FileLine({ file, isWritten = false }: Props) {
  const texts = useTexts().changes;
  const [name, ...folders] = file.path.split("/").reverse();
  const state = texts.states[file.state];
  return (
    <>
      <span className="kind" role="img" aria-label={state} title={state}>
        {{ added: "A", changed: "M", deleted: "D" }[file.state]}
      </span>
      <span className="path" title={file.path}>
        <b>{name}</b>
        {isWritten && <em> {texts.writing}</em>} <small>{folders.reverse().join("/")}</small>
      </span>
      {file.texts && <Lines of={[file]} />}
    </>
  );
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
