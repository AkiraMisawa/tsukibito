import { parseDiffFromFile, processFile, type SelectedLineRange } from "@pierre/diffs";
import { FileDiff, type FileDiffProps } from "@pierre/diffs/react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChangedFile, ChangedText, Compared } from "../shared/chat.ts";
import { showUnseen } from "../shared/unseen.ts";
import { fetchTexts } from "./api.ts";
import { findLines, isShown, rootOf } from "./differenceLines.ts";
import { LOOK, useLibraryTexts } from "./differenceLook.ts";
import { useTexts } from "./language.ts";
import { Unseen } from "./Unseen.tsx";
import type { ShownNote } from "./useNotes.ts";

type Props = {
  chatId: string;
  /** The name of the copy that the file is in */
  repository: string;
  file: ChangedFile;
  /** Whether what was there stands on the left, and what is new on the right */
  split: boolean;
  /** Whether what differs only in spaces is left out */
  withoutSpaces: boolean;
  /** The hash of what the user has seen, to show only what has changed since. null if it had no text */
  since?: string | null;
  /** Called if what the user has seen is no longer there. */
  onLost: () => void;
  /** The lines that the keys have marked */
  marked: SelectedLineRange | null;
  /** Called after the lines were drawn, also again, such as with their colours. false if the file can't be shown */
  onDrawn: (isShown: boolean) => void;
  /** Called with each new version, once it is on the screen, and with the one before */
  onVersion: (before: string | undefined, after: string) => void;
  onAdd: (lines: SelectedLineRange) => void;
  /** What the user says about lines of this file */
  notes: ShownNote[];
  /** Which of them is being written, so that its lines are marked */
  writing: string | undefined;
  /** `isLost` means that its lines aren't there any more, or that nobody sees them. */
  renderNote: (note: ShownNote, isLost: boolean) => ReactNode;
  onError: (error: unknown) => void;
};

/** What is different in a file. Stays as it is until the next version has loaded */
export default function CodeDifference(props: Props) {
  const { chatId, repository, file, split, withoutSpaces, since, notes, renderNote, onError } = props;
  const latest = useRef(props);
  latest.current = props;
  const { changes: texts, notes: noteTexts } = useTexts();
  const { path } = file;
  const { before: first = null, after = null } = file.texts ?? {};
  const before = since === undefined ? first : since;
  const [shown, setShown] = useState<{ id: string; texts: Compared | null } | null>(null);

  useLibraryTexts();

  useEffect(() => {
    if (!file.texts) return;
    let current = true;
    const id = `${before} ${after} ${withoutSpaces}`;
    const show = (texts: Compared | null) => current && setShown({ id, texts });
    fetchTexts(chatId, repository, { before, after }, withoutSpaces).then(show, (error) => {
      if (since === undefined) onError(error);
      else if (current) latest.current.onLost();
    });
    return () => {
      current = false;
    };
  }, [chatId, repository, before, after, withoutSpaces]);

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
    if (!hasLines(shown.texts)) latest.current.onDrawn(false);
    const text = shown.texts?.after ?? "";
    latest.current.onVersion(known.current, text);
    known.current = text;
  }, [shown]);

  const difference = useMemo(() => {
    if (!hasLines(shown?.texts)) return null;
    const { id, texts } = shown!;
    const cacheKey = `${path} ${id}`;
    const version = (name: keyof ChangedText) => ({
      name: path,
      contents: showUnseen(texts![name] ?? ""),
      cacheKey: `${cacheKey} ${name}`,
    });
    const [oldFile, newFile] = [version("before"), version("after")];
    if (texts!.hunks === null) return parseDiffFromFile(oldFile, newFile);
    // Git has counted these changes. The library would find others, which split what belongs together.
    return { ...processFile(`--- a\n+++ b\n${texts!.hunks}`, { cacheKey, oldFile, newFile })!, name: path, prevName: undefined };
  }, [shown, path]);

  const places = new Map(notes.map(({ id, lines }) => [id, shown?.texts && difference ? findLines(lines, shown.texts) : null]));
  const at = places.get(props.writing ?? "");
  const written = useMemo(() => at ?? null, [at?.side, at?.start, at?.end]);
  const placed = notes.filter(({ id }) => places.get(id));
  const annotations = placed.map(({ id }) => ({ side: places.get(id)!.side, lineNumber: places.get(id)!.end, metadata: id }));
  /** The library draws everything again when they are new. */
  const lineAnnotations = useMemo(() => annotations, [JSON.stringify(annotations)]);
  /** Notes on lines that the library hides */
  const [hidden, setHidden] = useState("");
  const findHidden = useRef<() => void>(null!);
  findHidden.current = () => {
    const away = placed.filter(({ id }) => !isShown(box.current, places.get(id)!));
    if (box.current) setHidden(away.map(({ id }) => id).join(" "));
  };
  useLayoutEffect(() => findHidden.current());
  const lost = notes.filter(({ id }) => !places.get(id) || hidden.split(" ").includes(id));

  // The library draws everything again when one of these is new.
  const options = useMemo<FileDiffProps<string, undefined>["options"]>(
    () => ({
      ...LOOK,
      diffStyle: split ? "split" : "unified",
      // A line that says that two lines are hidden is no shorter than these.
      collapsedContextThreshold: 4,
      enableGutterUtility: true,
      onLineSelectionStart: setPulled,
      onLineSelectionChange: setPulled,
      onLineSelectionEnd: () => setPulled(null),
      onGutterUtilityClick: (range) => latest.current.onAdd(range),
      onPostRender: (_, __, phase) => {
        if (phase === "unmount") return;
        findHidden.current();
        latest.current.onDrawn(true);
        if (pointer.current && !buttonIn(box.current)) moveAgain(box.current, pointer.current);
      },
    }),
    [split],
  );

  if (!file.texts || shown?.texts === null) return <p className="dim">{texts.noText}</p>;
  if (!shown) return null;
  const isOnlySpaces = since === undefined ? file.withoutSpaces?.count === 0 : withoutSpaces && !difference;
  return (
    <>
      {(isOnlySpaces || !difference) && <p className="dim">{isOnlySpaces ? texts.onlySpaces : texts.sameText}</p>}
      <Unseen before={shown.texts.before ?? ""} after={shown.texts.after ?? ""} />
      {lost.map((note) => (
        <Fragment key={note.id}>{renderNote(note, true)}</Fragment>
      ))}
      {difference && (
        <div
          ref={box}
          onPointerMove={({ nativeEvent }) => {
            pointer.current = nativeEvent;
            // The library gives it no name.
            const button = buttonIn(box.current);
            if (button) button.title = noteTexts.begin;
          }}
          onPointerLeave={() => (pointer.current = null)}
        >
          <FileDiff
            fileDiff={difference}
            selectedLines={pulled ?? props.marked ?? written}
            options={options}
            lineAnnotations={lineAnnotations}
            renderAnnotation={({ metadata: id }) => {
              const note = notes.find((note) => note.id === id);
              return note && !lost.includes(note) && <Fragment key={id}>{renderNote(note, places.get(id)?.isOther === true)}</Fragment>;
            }}
          />
        </div>
      )}
    </>
  );
}

/** Whether there is something to draw. A file that has only moved has the same text. */
const hasLines = (texts: Compared | null | undefined) => !!texts && texts.hunks !== "";

/** The button on the line under the pointer */
const buttonIn = (box: Element | null) => rootOf(box)?.querySelector<HTMLElement>("[data-utility-button]");

/**
 * The library puts the button on a line when the pointer moves there. So it is gone after the lines
 * were drawn again under a pointer that rests, such as when they get their colours.
 */
function moveAgain(box: Element | null, last: PointerEvent): void {
  rootOf(box)?.elementFromPoint(last.clientX, last.clientY)?.dispatchEvent(new PointerEvent("pointermove", last));
}
