import { processFile } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
import { useEffect, useMemo, useState } from "react";
import type { Compared } from "../shared/chat.ts";
import { showUnseen } from "../shared/unseen.ts";
import { Difference } from "./ChangeView.tsx";
import { LOOK, useLibraryTexts } from "./differenceLook.ts";

type Props = {
  path: string;
  /** As Git writes it, without the names and hashes at its beginning */
  patch: string;
  /** Gets the whole texts, so that the user can see the lines around a change. Not set if there is no way to get them */
  load?: () => Promise<Compared | null>;
};

/** What is different in a file, read from a patch */
export default function PatchDifference({ path, patch, load }: Props) {
  useLibraryTexts();
  /** undefined until they are there. null if there are none, and only the patch is shown */
  const [texts, setTexts] = useState<Compared | null | undefined>(load ? undefined : null);
  useEffect(() => {
    load?.().then(setTexts, () => setTexts(null));
  }, []);
  const shown = useMemo(() => showUnseen(patch), [patch]);
  const parts = useMemo(() => (texts === undefined ? null : read(path, shown, texts)), [path, shown, texts]);
  if (!parts) return <Difference text={shown} />;
  return (
    <>
      {parts.about && <pre className="content">{parts.about}</pre>}
      <div className="content drawn">
        <FileDiff fileDiff={parts.difference} options={LOOK} />
      </div>
    </>
  );
}

/** The letter beside the name of the file says it already. */
const USUAL = /^(new|deleted) file mode 100644\n/;

/** What stands above the lines, and the lines. null if the library wouldn't show all of them */
function read(path: string, patch: string, texts: Compared | null) {
  const start = patch.search(/^@@/m);
  const lines = patch.slice(start);
  // It leaves out what has no mark, such as that a file becomes a link.
  if (start === -1 || lines.split("\n").some((line) => !/^[-+ @\\]/.test(line))) return null;
  const version = (contents: string | null | undefined) => (contents ? { name: path, contents: showUnseen(contents) } : undefined);
  const files = texts && { oldFile: version(texts.before), newFile: version(texts.after) };
  try {
    const difference = processFile(`--- a\n+++ b\n${lines}`, { ...files, throwOnError: true })!;
    return { about: patch.slice(0, start).replace(USUAL, "").trimEnd(), difference: { ...difference, name: path, prevName: undefined } };
  } catch {
    return null;
  }
}
