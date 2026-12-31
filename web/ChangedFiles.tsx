import type { ChangedCopy, ChangedFile } from "../shared/chat.ts";
import { FileLine } from "./FileLine.tsx";
import { useTexts } from "./language.ts";
import type { SeenState } from "./useSeen.ts";
import { listFiles } from "./useWritten.ts";

type ListProps = {
  copies: ChangedCopy[];
  /** Whether the user has seen a file */
  stateOf: (key: string, file: ChangedFile) => SeenState;
  /** The path of the file that is being written */
  writing: string | undefined;
  /** Called with the key of a file */
  onChoose: (key: string) => void;
};

/** The files that are different, which of them is being written, and which the user has seen */
export function ChangedFiles({ copies, stateOf, writing, onChoose }: ListProps) {
  const written = writing?.replaceAll("\\", "/");
  return (
    <nav aria-label={useTexts().changes.title}>
      {copies.map((copy) => (
        <section key={copy.repository}>
          {copies.length > 1 && <h3>{copy.repository}</h3>}
          <ul>
            {listFiles([copy]).map(({ key, file }) => (
              <li key={key}>
                <button type="button" onClick={() => onChoose(key)}>
                  <FileLine file={file} isWritten={!!written?.endsWith(`/${key}`)} seen={stateOf(key, file)} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
