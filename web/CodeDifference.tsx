import { createCSSVariablesTheme, i18n, registerCustomTheme, type SelectedLineRange } from "@pierre/diffs";
import { MultiFileDiff, type MultiFileDiffProps } from "@pierre/diffs/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangedFile, ChangedText } from "../shared/chat.ts";
import type { LinesPart } from "../shared/inquiries.ts";
import { fetchTexts } from "./api.ts";
import { useLanguage, useTexts } from "./language.ts";
import { nameLines, type AddPart } from "./parts.ts";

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
  onAdd: AddPart;
  onError: (error: unknown) => void;
};

/** What is different in a file. Stays as it is until the next version has loaded */
export default function CodeDifference({ chatId, repository, file, split, onWritten, onAdd, onError }: Props) {
  const language = useLanguage();
  const { changes: texts, parts } = useTexts();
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

  /** The lines that the user is about to add to the message */
  const [marked, setMarked] = useState<SelectedLineRange | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** The last move of the pointer, while it is there */
  const pointer = useRef<PointerEvent>(null);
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

  const add = useRef(onAdd);
  add.current = onAdd;
  // The library draws everything again when one of these is new.
  const options = useMemo<MultiFileDiffProps<undefined, undefined>["options"]>(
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
      onLineSelectionStart: setMarked,
      onLineSelectionChange: setMarked,
      onLineSelectionEnd: () => setMarked(null),
      onGutterUtilityClick: (range) => {
        const part = readLines(box.current, split, range);
        const change = `${repository}/${path}`;
        add.current({ file: { path: change, title: nameLines(change, part.lines) }, ...part, writer: null });
      },
      onPostRender: () => pointer.current && !buttonIn(box.current) && moveAgain(box.current, pointer.current),
    }),
    [split, repository, path],
  );

  if (!file.texts || shown?.texts === null) return <p className="dim">{texts.noText}</p>;
  if (!files) return null;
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
      <MultiFileDiff {...files} selectedLines={marked} options={options} />
    </div>
  );
}

const rootOf = (box: Element | null) => box?.querySelector("diffs-container")?.shadowRoot;

/** The button on the line under the pointer */
const buttonIn = (box: Element | null) => rootOf(box)?.querySelector<HTMLElement>("[data-utility-button]");

/**
 * The library puts the button on a line when the pointer moves there. So it is gone after the lines
 * were drawn again under a pointer that rests, such as when they get their colours.
 */
function moveAgain(box: Element | null, last: PointerEvent): void {
  rootOf(box)?.elementFromPoint(last.clientX, last.clientY)?.dispatchEvent(new PointerEvent("pointermove", last));
}

/** The lines on the screen. Side by side, a line that hasn't changed is there twice. */
function linesIn(box: Element | null) {
  return [...(rootOf(box)?.querySelectorAll<HTMLElement>("[data-line]") ?? [])].map((line) => {
    const { line: number, lineType, lineIndex } = line.dataset;
    /** Where it stands from the top, if everything is below each other, and if it is side by side */
    const [order = 0, row = 0] = lineIndex!.split(",").map(Number);
    const mark = { "change-addition": "+", "change-deletion": "-" }[lineType!] ?? " ";
    // What was there before has numbers of its own.
    const isOld = mark === "-" || line.closest("[data-deletions]") !== null;
    return { line, number: Number(number), mark, isOld, order, row };
  });
}

/** The first line on the screen from where two versions of a file differ */
function findLine(box: Element | null, before: string, after: string): Element | undefined {
  const known = before.split("\n");
  const first = after.split("\n").findIndex((line, index) => line !== known[index]) + 1;
  return linesIn(box).find(({ isOld, number }) => !isOld && number >= first)?.line;
}

type Marked = Pick<LinesPart, "lines" | "gone" | "text">;

/** What the user has marked on the screen. A line that hasn't changed gets the number that it has now. */
function readLines(box: Element | null, split: boolean, range: SelectedLineRange): Marked {
  const { start, end, side, endSide = side } = range;
  const all = linesIn(box);
  const place = split ? "row" : "order";
  const find = (number: number, side?: string) =>
    all.find((line) => line.number === number && line.isOld === (side === "deletions"))![place];
  const [first, last] = [find(start, side), find(end, endSide)].sort((a, b) => a - b) as [number, number];
  const isMarked = ({ isOld, [place]: at }: (typeof all)[number]) =>
    at >= first && at <= last && (!split || side !== endSide || isOld === (side === "deletions"));
  const orders = new Set(all.filter(isMarked).map(({ order }) => order));
  const marked = all
    .filter(({ order, mark, isOld }) => orders.has(order) && (mark === "-" || !isOld))
    .sort((a, b) => a.order - b.order);
  const now = marked.filter(({ isOld }) => !isOld);
  const numbers = (now.length > 0 ? now : marked).map(({ number }) => number);
  return {
    lines: [...new Set([numbers[0], numbers.at(-1)])].join("-"),
    ...(now.length === 0 && { gone: true }),
    text: marked.map(({ line, mark }) => `${mark}${line.textContent.replace(/\n$/, "")}`).join("\n"),
  };
}
