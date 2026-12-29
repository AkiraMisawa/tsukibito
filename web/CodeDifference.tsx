import { createCSSVariablesTheme, i18n, registerCustomTheme } from "@pierre/diffs";
import { MultiFileDiff } from "@pierre/diffs/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangedFile, ChangedText } from "../shared/chat.ts";
import { fetchTexts } from "./api.ts";
import { useLanguage, useTexts } from "./language.ts";

const THEME = "tsukibito";
registerCustomTheme(
  THEME,
  () => Promise.resolve(createCSSVariablesTheme({ name: THEME, variablePrefix: "--code-" })),
  "diffs",
);

export type FindLine = () => Element | undefined;

type Props = {
  chatId: string;
  /** The name of the copy that the file is in */
  repository: string;
  file: ChangedFile;
  /** Whether what was there stands on the left, and what is new on the right */
  split: boolean;
  /** Called when a new version comes. The first line that is new in it is what `find` finds, once it is on the screen */
  onWritten?: (find?: FindLine) => void;
  onError: (error: unknown) => void;
};

/** What is different in a file. Stays as it is until the next version has loaded */
export default function CodeDifference({ chatId, repository, file, split, onWritten, onError }: Props) {
  const language = useLanguage();
  const texts = useTexts().changes;
  const { path } = file;
  const { before = null, after = null } = file.texts ?? {};
  const [shown, setShown] = useState<{ hashes: ChangedText; texts: ChangedText | null } | null>(null);

  useLayoutEffect(() => {
    const { unchanged, showAll, showLine, noNewline } = texts;
    const messages = { unmodifiedLines: unchanged, expandAll: showAll, expandLine: showLine, noNewlineAtEndOfFile: noNewline };
    i18n.set({ locale: language, messages });
  }, [language]);

  useEffect(() => {
    if (!file.texts) return;
    let current = true;
    const hashes = { before, after };
    fetchTexts(chatId, repository, hashes).then((texts) => current && setShown({ hashes, texts }), onError);
    return () => {
      current = false;
    };
  }, [chatId, repository, before, after]);

  const box = useRef<HTMLDivElement>(null);
  /** The text of the version before */
  const known = useRef<string>(undefined);
  useEffect(() => {
    if (!shown) return;
    const text = shown.texts?.after ?? "";
    const before = known.current;
    onWritten?.(before === undefined ? undefined : () => findLine(box.current, before, text));
    known.current = text;
  }, [shown]);

  const files = useMemo(() => {
    if (!shown?.texts) return null;
    const { hashes, texts } = shown;
    const version = (name: keyof ChangedText) => ({ name: path, contents: texts[name] ?? "", cacheKey: `${path} ${hashes[name]}` });
    return { oldFile: version("before"), newFile: version("after") };
  }, [shown, path]);

  if (!file.texts || shown?.texts === null) return <p className="dim">{texts.noText}</p>;
  if (!files) return null;
  return (
    <div ref={box}>
      <MultiFileDiff
        {...files}
        options={{
          theme: { light: THEME, dark: THEME },
          themeType: "system",
          diffStyle: split ? "split" : "unified",
          disableFileHeader: true,
          overflow: "wrap",
          hunkSeparators: "line-info",
          diffIndicators: "classic",
          lineDiffType: "word-alt",
          // A line that says that two lines are hidden is no shorter than these.
          collapsedContextThreshold: 4,
        }}
      />
    </div>
  );
}

/** The first line on the screen from where two versions of a file differ */
function findLine(box: Element | null, before: string, after: string): Element | undefined {
  const known = before.split("\n");
  const first = after.split("\n").findIndex((line, index) => line !== known[index]) + 1;
  // What was there before has numbers of its own.
  const isNew = '[data-line]:not([data-deletions] *, [data-line-type="change-deletion"])';
  const lines = box?.querySelector("diffs-container")?.shadowRoot?.querySelectorAll(isNew) ?? [];
  return [...lines].find((line) => Number(line.getAttribute("data-line")) >= first);
}
