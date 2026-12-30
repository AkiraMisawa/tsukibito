import type { SelectedLineRange } from "@pierre/diffs";
import { Fragment, lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import type { ChangedCopy } from "../shared/chat.ts";
import type { LineNote } from "../shared/lineNotes.ts";
import { fetchTexts, putAwayNote } from "./api.ts";
import { ChangedFiles } from "./ChangedFiles.tsx";
import { ChangeNumber } from "./ChangeNumber.tsx";
import { firstDifference, readLines } from "./differenceLines.ts";
import { Edge } from "./Edge.tsx";
import { FileLine, Lines } from "./FileLine.tsx";
import { keyAlone } from "./keys.ts";
import { useTexts } from "./language.ts";
import { NoteBox } from "./NoteBox.tsx";
import { nameLines, type AddPart } from "./parts.ts";
import { SeenBox } from "./SeenBox.tsx";
import { useShortcutHint, useShortcuts } from "./shortcuts.ts";
import type { useAbout } from "./useAbout.ts";
import { useEscape } from "./useEscape.ts";
import { useHeld } from "./useHeld.ts";
import { useNotes, type ShownNote } from "./useNotes.ts";
import { useSeen } from "./useSeen.ts";
import { useShortcut } from "./useShortcut.ts";
import { useWalk } from "./useWalk.ts";
import { listFiles, type Written } from "./useWritten.ts";

// It comes with a large library, which only this pane needs.
const CodeDifference = lazy(() => import("./CodeDifference.tsx"));

/** Up to this many files are open from the beginning. */
const FEW_FILES = 20;

type ButtonProps = { changes: ChangedCopy[]; isOpen: boolean; onPress: () => void };

/** How much is different in the copies of a conversation. Opens the pane with it */
export function ChangesButton({ changes, isOpen, onPress }: ButtonProps) {
  const texts = useTexts().changes;
  const files = changes.flatMap(({ files }) => files);
  const { "aria-keyshortcuts": keys } = useShortcutHint("changes", "");
  const key = keyAlone(useShortcuts().changes);
  const isHeld = useHeld();
  return (
    <button
      type="button"
      className="made-item"
      aria-expanded={isOpen}
      aria-keyshortcuts={keys}
      data-hint={(isHeld && key) || undefined}
      onClick={onPress}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 2.500v6M5 5.500h6M5 12.500h6" />
      </svg>
      {texts.files(files.length)}
      <Lines of={files} />
    </button>
  );
}

type PaneProps = {
  /** The path of the file that is being written */
  writing: string | undefined;
  chatId: string;
  /** null while the app doesn't know, such as after it has started again */
  changes: ChangedCopy[] | null;
  /** Whether a reply is in progress */
  running: boolean;
  /** See `useWritten` */
  written: Written | null;
  /** Whether the user has opened it with the keys, to go through the lines at once */
  entersAtOnce: boolean;
  /** Adds lines to the message, where the user goes on */
  onAdd: AddPart;
  /** What the message is about that the user writes, with their notes on lines */
  message: Pick<ReturnType<typeof useAbout>, "about" | "write">;
  /** Those that the user has sent */
  lineNotes: LineNote[];
  /** The id of a note that the user wants to see, in a new object each time */
  sought: { note: string } | null;
  /** Sends the message with all notes. */
  onSend: () => void;
  /** Goes back to the message. */
  onLeave: () => void;
  onClose: () => void;
  onError: (error: unknown) => void;
};

/** What is different in the copies of a conversation, beside it. It grows with the work. */
export function ChangesPane(props: PaneProps) {
  const { chatId, changes, writing, running, written, entersAtOnce, message, lineNotes, sought, onAdd, onSend, onLeave, onClose, onError } = props;
  const { changes: texts, notes: notesTexts } = useTexts();
  /** Whether what is written comes into view */
  const [follows, setFollows] = useState(true);
  const [atFirst] = useState(written);
  /** The key of the file that was written last since the pane has opened */
  const last = written === atFirst ? null : written!.key;
  const [split, setSplit] = useState(false);
  /** Whether what differs only in spaces is left out */
  const [ignoresSpaces, setIgnoresSpaces] = useState(false);
  /** What the user has opened or closed, or the work has opened */
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  /** Whether the other files are open. Not set until the user has opened or closed all */
  const [others, setOthers] = useState<boolean>();
  const differences = useRef<HTMLDivElement>(null);
  /** The last that the app has said */
  const [known, setKnown] = useState(changes);
  const all = changes ?? known ?? [];
  const copies = ignoresSpaces ? all.map(leaveOutSpaces) : all;
  const files = listFiles(copies);
  useEscape(onClose);

  const choose = (key: string, open: boolean) => setChosen((chosen) => ({ ...chosen, [key]: open }));

  const parts = useRef<HTMLDivElement>(null);
  /** What was brought into view, until the user moves on */
  const aim = useRef<[key: string, find?: () => Element | undefined] | null>(null);
  const number = useRef<HTMLInputElement>(null);
  const keysId = useId();

  /** Brings a file into view, or a line of it. */
  function goTo(key: string, find?: () => Element | undefined) {
    aim.current = [key, find];
    const box = differences.current!;
    const part = box.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (!part) return;
    const line = find?.();
    const { top } = (line ?? part).getBoundingClientRect();
    // A line has some of what stands before it above it.
    const above = line ? box.clientHeight / 3 : 0;
    box.scrollTo({ top: box.scrollTop + top - box.getBoundingClientRect().top - above });
  }

  useEffect(() => {
    if (changes) setKnown(changes);
  }, [changes]);
  useEffect(() => {
    if (last && follows) choose(last, true);
  }, [written]);

  function follow() {
    setFollows(!follows);
    if (follows || !last) return;
    choose(last, true);
    goTo(last);
  }

  // It stays there while the differences above it are loading and get their colours.
  useEffect(() => {
    const sizes = new ResizeObserver(() => aim.current && goTo(...aim.current));
    sizes.observe(parts.current!);
    return () => sizes.disconnect();
  }, []);

  /** Whoever does something there wants to read, and not to be taken somewhere else. */
  function stay() {
    aim.current = null;
    setFollows(false);
  }

  const seen = useSeen(chatId);
  /** The files whose whole difference the user wants to see, not only what has changed since they saw it */
  const [whole, setWhole] = useState<string[]>([]);
  const showWhole = (key: string, isWhole: boolean) =>
    setWhole((whole) => [...whole.filter((other) => other !== key), ...(isWhole ? [key] : [])]);
  const seenFiles = files.filter(({ key, file }) => seen.stateOf(key, file) === "seen").map(({ key }) => key);

  const isOpen = (key: string) => chosen[key] ?? (seenFiles.includes(key) ? false : (others ?? files.length <= FEW_FILES));
  const isAnyOpen = files.some(({ key }) => isOpen(key));

  function toggleAll() {
    aim.current = null;
    setChosen(Object.fromEntries(files.map(({ key }) => [key, !isAnyOpen])));
    setOthers(!isAnyOpen);
  }

  function see(key: string) {
    aim.current = null;
    seen.toggle(key, files.find((each) => each.key === key)!.file);
    // The mark closes it, and it opens again once it has changed.
    setChosen(({ [key]: _, ...chosen }) => chosen);
    showWhole(key, false);
  }

  const walk = useWalk({
    box: differences,
    parts: files.map(({ key, file: { count } }) => ({ key, count, isOpen: isOpen(key), isSeen: seenFiles.includes(key) })),
    split,
    onOpen: (key) => choose(key, true),
    onStay: stay,
    onAdd: begin,
    onSee: see,
    onNumber: () => number.current!.focus(),
    onLeave,
  });

  const notes = useNotes(message, lineNotes);
  /** Whether the user has begun the note with the keys, and goes on with them after it */
  const usesKeys = useRef(false);

  function begin(key: string, range: SelectedLineRange) {
    const part = readLines(differences.current!.querySelector(`[data-key="${CSS.escape(key)}"]`), split, range);
    usesKeys.current = walk.isIn();
    stay();
    notes.begin({ file: { path: key, title: nameLines(key, part.lines) }, ...part, writer: null });
  }

  /** Leaves the field of a note. */
  function goOn() {
    if (usesKeys.current) walk.begin();
    else differences.current!.focus({ preventScroll: true });
  }

  const renderNote = (note: ShownNote, isLost: boolean, isApart = false) => (
    <NoteBox
      {...{ note, isLost, isApart }}
      running={running}
      isWriting={note.id === notes.writing}
      onChange={notes.change}
      onKeep={() => {
        const lines = notes.keep();
        // Without a word about them, they go along with what the user says in the message.
        if (lines) onAdd(lines);
        else goOn();
      }}
      onSend={() => {
        const lines = notes.keep();
        if (lines) return onAdd(lines);
        goOn();
        onSend();
      }}
      onCancel={() => {
        notes.cancel();
        goOn();
      }}
      onEdit={() => notes.edit(note.id)}
      onDelete={() => notes.drop(note.id)}
      onReply={() => {
        const { key, lines } = note;
        usesKeys.current = false;
        notes.begin({ file: { path: key, title: nameLines(key, lines.lines) }, ...lines, writer: null });
      }}
      onPutAway={() => void putAwayNote(chatId, note.id).catch(onError)}
    />
  );
  const apart = notes.all.filter((note) => !files.some(({ key }) => key === note.key));

  useEffect(() => {
    const note = notes.all.find(({ id }) => id === sought?.note);
    if (!note) return;
    stay();
    choose(note.key, true);
    goTo(note.key, () => differences.current!.querySelector(`[data-note="${note.id}"]`) ?? undefined);
  }, [sought]);

  useShortcut("changes", () =>
    walk.isIn() || document.activeElement === number.current ? onLeave() : walk.begin(),
  );

  /** Begins with the line that was written last. */
  async function beginWhereWritten({ key, before }: Written) {
    differences.current!.focus();
    stay();
    const { repository, file } = files.find((each) => each.key === key)!;
    const texts = await fetchTexts(chatId, repository, { before, after: file.texts!.after });
    // The user can have gone somewhere else meanwhile.
    if (walk.isIn() || document.activeElement !== differences.current) return;
    walk.goToLine(key, firstDifference(texts?.before ?? "", texts?.after ?? ""));
  }

  useEffect(() => {
    if (!entersAtOnce) return;
    if (running && written && files.some(({ key }) => key === written.key)) beginWhereWritten(written).catch(onError);
    else walk.begin();
  }, []);

  function onVersion(key: string, before: string | undefined, after: string) {
    walk.onVersion(key, before, after);
    if (!follows || key !== last) return;
    goTo(key, before === undefined ? undefined : () => walk.lineAt(key, firstDifference(before, after)));
  }

  /** Whoever uses the mouse there has no line marked. */
  function leaveToMouse() {
    stay();
    walk.scroll();
  }

  return (
    <aside className="panel pane beside changes" aria-label={texts.title}>
      <Edge of="file" />
      <header>
        <h2>{texts.title}</h2>
        {files.length > 0 && <Lines of={files.map(({ file }) => file)} />}
        {walk.total > 0 && (
          <ChangeNumber
            at={walk.at}
            total={walk.total}
            field={number}
            onGo={(number) => {
              differences.current!.focus({ preventScroll: true });
              walk.goToChange(number);
            }}
            onBack={walk.begin}
          />
        )}
        {seenFiles.length > 0 && <span className="seen-count">{texts.seenCount(seenFiles.length, files.length)}</span>}
        <span className="choices">
          {running && (
            <button type="button" className="plain" aria-pressed={follows} onClick={follow}>
              {texts.follow}
            </button>
          )}
          {files.some(({ file }) => file.withoutSpaces) && (
            <button type="button" className="plain" aria-pressed={ignoresSpaces} onClick={() => setIgnoresSpaces(!ignoresSpaces)}>
              {texts.ignoreSpaces}
            </button>
          )}
          <button type="button" className="plain" aria-pressed={split} onClick={() => setSplit(!split)}>
            {texts.split}
          </button>
          {files.length > 1 && (
            <button type="button" className="plain" onClick={toggleAll}>
              {isAnyOpen ? texts.closeAll : texts.openAll}
            </button>
          )}
        </span>
        <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      {changes?.length === 0 && <p className="dim">{texts.none}</p>}
      <ChangedFiles
        {...{ copies, writing }}
        stateOf={seen.stateOf}
        onChoose={(key) => {
          stay();
          choose(key, true);
          goTo(key);
        }}
      />
      <div
        className="differences"
        ref={differences}
        role="group"
        aria-label={texts.differences}
        aria-describedby={keysId}
        tabIndex={0}
        onWheel={leaveToMouse}
        onPointerDown={leaveToMouse}
        onKeyDown={(event) => {
          stay();
          walk.onKeyDown(event);
        }}
        onScroll={walk.onScroll}
        // The window can lose the focus, too. Then the user goes on when they come back.
        onBlur={() => document.activeElement !== differences.current && walk.rest()}
      >
        <div ref={parts}>
          {apart.map((note) => (
            <Fragment key={note.id}>{renderNote(note, true, true)}</Fragment>
          ))}
          {files.map(({ key, repository, file }) => (
            <details
              key={key}
              data-key={key}
              open={isOpen(key)}
              onToggle={({ currentTarget: { open } }) => open !== isOpen(key) && choose(key, open)}
            >
              <summary>
                <FileLine file={file}>
                  {!isOpen(key) && notes.all.some((note) => note.key === key) && (
                    <small>{notesTexts.count(notes.all.filter((note) => note.key === key).length)}</small>
                  )}
                  <SeenBox path={file.path} isSeen={seenFiles.includes(key)} onToggle={() => see(key)} />
                </FileLine>
              </summary>
              {isOpen(key) && file.texts && seen.stateOf(key, file) === "changed" && (
                <p className="since">
                  {whole.includes(key) ? texts.allShown : texts.sinceShown}{" "}
                  <button type="button" className="link" onClick={() => showWhole(key, !whole.includes(key))}>
                    {whole.includes(key) ? texts.showSince : texts.showAllOfIt}
                  </button>
                </p>
              )}
              {isOpen(key) && (
                <Suspense>
                  <CodeDifference
                    {...{ chatId, repository, file, split, onError }}
                    withoutSpaces={ignoresSpaces && !!file.withoutSpaces}
                    since={seen.stateOf(key, file) === "changed" && !whole.includes(key) ? seen.textOf(key) : undefined}
                    onLost={() => showWhole(key, true)}
                    marked={walk.marks?.key === key ? walk.marks.lines : null}
                    onDrawn={(isShown) => walk.onDrawn(key, isShown)}
                    onVersion={(before, after) => onVersion(key, before, after)}
                    onAdd={(range) => begin(key, range)}
                    notes={notes.all.filter((note) => note.key === key)}
                    writing={notes.writing}
                    renderNote={renderNote}
                  />
                </Suspense>
              )}
            </details>
          ))}
        </div>
      </div>
      <p className="keys" id={keysId} hidden={!walk.marks}>
        {KEYS.map(([name, keys]) => (
          <span key={name}>
            <kbd>{keys}</kbd> {texts.keys[name]}
          </span>
        ))}
      </p>
    </aside>
  );
}

/** Gives the files of a copy their numbers without what differs only in spaces. */
const leaveOutSpaces = ({ files, ...copy }: ChangedCopy): ChangedCopy => ({
  ...copy,
  files: files.map((file) => ({ ...file, ...file.withoutSpaces })),
});

/** What the keys do while the user goes through the lines */
const KEYS = [
  ["move", "↑↓"],
  ["take", keyAlone("Mod+Shift+↑↓")],
  ["note", "Enter"],
  ["next", "N"],
  ["number", "G"],
  ["seen", "V"],
  ["back", "Esc"],
] as const;
