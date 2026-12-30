import {
  createCSSVariablesTheme,
  i18n,
  parseDiffFromFile,
  processFile,
  registerCustomTheme,
  type SelectedLineRange,
} from "@pierre/diffs";
import { FileDiff, type FileDiffProps } from "@pierre/diffs/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangedFile, ChangedText, Compared } from "../shared/chat.ts";
import { fetchTexts } from "./api.ts";
import { rootOf } from "./differenceLines.ts";
import { useLanguage, useTexts } from "./language.ts";

const THEME = "tsukibito";
registerCustomTheme(
  THEME,
  () => Promise.resolve(createCSSVariablesTheme({ name: THEME, variablePrefix: "--code-" })),
  "diffs",
);

type Props = {
  chatId: string;
  /** The name of the copy that the file is in */
  repository: string;
  file: ChangedFile;
  /** Whether what was there stands on the left, and what is new on the right */
  split: boolean;
  /** The lines that the keys have marked */
  marked: SelectedLineRange | null;
  /** Called after the lines were drawn, also again, such as with their colours. false if the file can't be shown */
  onDrawn: (isShown: boolean) => void;
  /** Called with each new version, once it is on the screen, and with the one before */
  onVersion: (before: string | undefined, after: string) => void;
  onAdd: (lines: SelectedLineRange) => void;
  onError: (error: unknown) => void;
};

/** What is different in a file. Stays as it is until the next version has loaded */
export default function CodeDifference(props: Props) {
  const { chatId, repository, file, split, onError } = props;
  const latest = useRef(props);
  latest.current = props;
  const language = useLanguage();
  const { changes: texts, parts } = useTexts();
  const { path } = file;
  const { before = null, after = null } = file.texts ?? {};
  const [shown, setShown] = useState<{ hashes: ChangedText; texts: Compared | null } | null>(null);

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

  /** The lines that the user pulls the button over */
  const [pulled, setPulled] = useState<SelectedLineRange | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** The last move of the pointer, while it is there */
  const pointer = useRef<PointerEvent>(null);
  /** The text of the version before */
  const known = useRef<string>(undefined);
  // Before the screen shows it, so that what the user reads can stay where it is.
  useLayoutEffect(() => {
    if (!shown) return;
    if (!shown.texts) latest.current.onDrawn(false);
    const text = shown.texts?.after ?? "";
    latest.current.onVersion(known.current, text);
    known.current = text;
  }, [shown]);

  const difference = useMemo(() => {
    if (!shown?.texts) return null;
    const { hashes, texts } = shown;
    const version = (name: keyof ChangedText) => ({ name: path, contents: texts[name] ?? "", cacheKey: `${path} ${hashes[name]}` });
    const [oldFile, newFile] = [version("before"), version("after")];
    if (texts.hunks === null) return parseDiffFromFile(oldFile, newFile);
    // Git has counted these changes. The library would find others, which split what belongs together.
    const cacheKey = `${path} ${hashes.before} ${hashes.after}`;
    return { ...processFile(`--- a\n+++ b\n${texts.hunks}`, { cacheKey, oldFile, newFile })!, name: path, prevName: undefined };
  }, [shown, path]);

  // The library draws everything again when one of these is new.
  const options = useMemo<FileDiffProps<undefined, undefined>["options"]>(
    () => ({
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
      enableGutterUtility: true,
      onLineSelectionStart: setPulled,
      onLineSelectionChange: setPulled,
      onLineSelectionEnd: () => setPulled(null),
      onGutterUtilityClick: (range) => latest.current.onAdd(range),
      onPostRender: (_, __, phase) => {
        if (phase === "unmount") return;
        latest.current.onDrawn(true);
        if (pointer.current && !buttonIn(box.current)) moveAgain(box.current, pointer.current);
      },
    }),
    [split],
  );

  if (!file.texts || shown?.texts === null) return <p className="dim">{texts.noText}</p>;
  if (!difference) return null;
  return (
    <div
      ref={box}
      onPointerMove={({ nativeEvent }) => {
        pointer.current = nativeEvent;
        // The library gives it no name.
        const button = buttonIn(box.current);
        if (button) button.title = parts.add;
      }}
      onPointerLeave={() => (pointer.current = null)}
    >
      <FileDiff fileDiff={difference} selectedLines={pulled ?? props.marked} options={options} />
    </div>
  );
}

/** The button on the line under the pointer */
const buttonIn = (box: Element | null) => rootOf(box)?.querySelector<HTMLElement>("[data-utility-button]");

/**
 * The library puts the button on a line when the pointer moves there. So it is gone after the lines
 * were drawn again under a pointer that rests, such as when they get their colours.
 */
function moveAgain(box: Element | null, last: PointerEvent): void {
  rootOf(box)?.elementFromPoint(last.clientX, last.clientY)?.dispatchEvent(new PointerEvent("pointermove", last));
}
