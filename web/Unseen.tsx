import { useMemo } from "react";
import { readPatch, type PatchLine } from "../shared/patch.ts";
import { newUnseen } from "../shared/unseen.ts";
import { useTexts } from "./language.ts";

/** Says above a file which characters have come into it that nobody sees. */
export function Unseen({ before, after }: { before: string; after: string }) {
  const texts = useTexts().changes;
  const names = useMemo(() => newUnseen(before, after), [before, after]);
  return names.length > 0 && <p className="notice">{texts.unseen(names.join(", "))}</p>;
}

/** The same for a difference as Git writes it */
export function UnseenInPatch({ patch }: { patch: string }) {
  const lines = useMemo(() => readPatch(patch), [patch]);
  const read = (mark: PatchLine["mark"]) => lines.flatMap((line) => (line.mark === mark ? line.text : [])).join("\n");
  return <Unseen before={read("-")} after={read("+")} />;
}
