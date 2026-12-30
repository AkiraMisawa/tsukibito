import type { FileProps } from "@pierre/diffs/react";
import { File } from "@pierre/diffs/react";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { Lines } from "../shared/namedFiles.ts";
import { copyCode, ownCopies } from "./copying.ts";
import { LOOK, useLibraryTexts } from "./differenceLook.ts";

type Props = {
  name: string;
  text: string;
  /** Marks them, and shows the first one when the file opens */
  lines?: Lines;
};

/** A text with the numbers of its lines, in the colours of its language */
export default function CodeText({ name, text, lines }: Props) {
  useLibraryTexts();
  /** Until the user has seen it. Later they read where they like. */
  const goal = useRef(lines?.[0]);
  // The library draws everything again when one of these is new.
  const file = useMemo(() => ({ name, contents: text }), [name, text]);
  const options = useMemo<FileProps<undefined, undefined>["options"]>(
    () => ({
      theme: LOOK.theme,
      themeType: LOOK.themeType,
      overflow: LOOK.overflow,
      disableFileHeader: true,
      onPostRender: (node) => {
        const line = node.shadowRoot?.querySelector(`[data-line="${goal.current}"]`);
        if (!line) return;
        goal.current = undefined;
        line.scrollIntoView({ block: "center" });
      },
    }),
    [],
  );
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ownCopies.set(frame.current!, () => copyCode(text));
  }, [text]);
  const [start, end] = lines ?? [];
  return (
    <div className="code-text" ref={frame}>
      <File file={file} options={options} selectedLines={start === undefined ? null : { start, end: end! }} />
    </div>
  );
}
