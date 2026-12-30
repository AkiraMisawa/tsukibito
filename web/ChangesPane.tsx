import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ChangedCopy, ChangedFile } from "../shared/chat.ts";
import type { FindLine } from "./CodeDifference.tsx";
import { Edge } from "./Edge.tsx";
import { useTexts } from "./language.ts";
import type { AddPart } from "./parts.ts";
import { useEscape } from "./useEscape.ts";

// It comes with a large library, which only this pane needs.
const CodeDifference = lazy(() => import("./CodeDifference.tsx"));

/** Up to this many files are open from the beginning. */
const FEW_FILES = 20;

type ButtonProps = { changes: ChangedCopy[]; isOpen: boolean; onPress: () => void };

/** How much is different in the copies of a conversation. Opens the pane with it */
export function ChangesButton({ changes, isOpen, onPress }: ButtonProps) {
  const texts = useTexts().changes;
  const files = changes.flatMap(({ files }) => files);
  return (
    <button type="button" className="made-item" aria-expanded={isOpen} onClick={onPress}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 2.500v6M5 5.500h6M5 12.500h6" />
      </svg>
      {texts.files(files.length)}
      <Lines of={files} />
    </button>
  );
}

/** A file of one of the copies. The path in `key` begins with the name of the copy */
type Shown = { key: string; repository: string; file: ChangedFile };

const listFiles = (copies: ChangedCopy[]): Shown[] =>
  copies.flatMap(({ repository, files }) => files.map((file) => ({ key: `${repository}/${file.path}`, repository, file })));

type ListProps = {
  copies: ChangedCopy[];
  /** The path of the file that is being written */
  writing: string | undefined;
  /** Called with the key of a file */
  onChoose: (key: string) => void;
};

/** The files that are different, and which of them is being written */
export function FileList({ copies, writing, onChoose }: ListProps) {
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
                  <FileLine file={file} isWritten={!!written?.endsWith(`/${key}`)} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

type PaneProps = Pick<ListProps, "writing"> & {
  chatId: string;
  /** null while the app doesn't know, such as after it has started again */
  changes: ChangedCopy[] | null;
  /** Whether a reply is in progress */
  running: boolean;
  /** Adds lines to the message */
  onAdd: AddPart;
  onClose: () => void;
  onError: (error: unknown) => void;
};

/** What is different in the copies of a conversation, beside it. It grows with the work. */
export function ChangesPane({ chatId, changes, writing, running, onAdd, onClose, onError }: PaneProps) {
  const texts = useTexts().changes;
  /** Whether what is written comes into view */
  const [follows, setFollows] = useState(true);
  /** The key of the file that was written last since the pane has opened */
  const [last, setLast] = useState<string | null>(null);
  const [split, setSplit] = useState(false);
  /** What the user has opened or closed, or the work has opened */
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const differences = useRef<HTMLDivElement>(null);
  /** The last that the app has said */
  const [known, setKnown] = useState(changes);
  const copies = changes ?? known ?? [];
  const files = listFiles(copies);
  useEscape(onClose);

  const choose = (key: string, open: boolean) => setChosen((chosen) => ({ ...chosen, [key]: open }));

  const parts = useRef<HTMLDivElement>(null);
  /** What was brought into view, until the user moves on */
  const aim = useRef<[key: string, find?: FindLine] | null>(null);

  /** Brings a file into view, or a line of it. */
  function goTo(key: string, find?: FindLine) {
    aim.current = [key, find];
    const box = differences.current!;
    const part = [...parts.current!.children].find((part) => (part as HTMLElement).dataset.key === key);
    if (!part) return;
    const line = find?.();
    const { top } = (line ?? part).getBoundingClientRect();
    // A line has some of what stands before it above it.
    const above = line ? box.clientHeight / 3 : 0;
    box.scrollTo({ top: box.scrollTop + top - box.getBoundingClientRect().top - above });
  }

  useEffect(() => {
    if (!changes) return;
    setKnown(changes);
    if (!known) return;
    const before = new Map(listFiles(known).map(({ key, file }) => [key, file]));
    const written = files.findLast(({ key, file }) => before.get(key)?.texts?.after !== file.texts?.after);
    if (!written) return;
    setLast(written.key);
    if (follows) choose(written.key, true);
  }, [changes]);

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

  return (
    <aside className="panel pane beside changes" aria-label={texts.title}>
      <Edge of="file" />
      <header>
        <h2>{texts.title}</h2>
        {files.length > 0 && <Lines of={files.map(({ file }) => file)} />}
        <span className="choices">
          {running && (
            <button type="button" className="plain" aria-pressed={follows} onClick={follow}>
              {texts.follow}
            </button>
          )}
          <button type="button" className="plain" aria-pressed={split} onClick={() => setSplit(!split)}>
            {texts.split}
          </button>
        </span>
        <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      {changes?.length === 0 && <p className="dim">{texts.none}</p>}
      <FileList
        {...{ copies, writing }}
        onChoose={(key) => {
          stay();
          choose(key, true);
          goTo(key);
        }}
      />
      <div className="differences" ref={differences} onWheel={stay} onPointerDown={stay} onKeyDown={stay}>
        <div ref={parts}>
          {files.map(({ key, repository, file }) => {
            const isOpen = chosen[key] ?? files.length <= FEW_FILES;
            return (
              <details key={key} data-key={key} open={isOpen} onToggle={({ currentTarget }) => choose(key, currentTarget.open)}>
                <summary>
                  <FileLine file={file} />
                </summary>
                {isOpen && (
                  <Suspense>
                    <CodeDifference
                      {...{ chatId, repository, file, split, onAdd, onError }}
                      onWritten={follows && key === last ? (find) => goTo(key, find) : undefined}
                    />
                  </Suspense>
                )}
              </details>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function FileLine({ file, isWritten = false }: { file: ChangedFile; isWritten?: boolean }) {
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
function Lines({ of }: { of: ChangedFile[] }) {
  const texts = useTexts().changes;
  const count = (what: "added" | "removed") => of.reduce((total, file) => total + file[what], 0);
  return (
    <span className="line-counts">
      <span aria-label={texts.added(count("added"))}>+{count("added")}</span>{" "}
      <span aria-label={texts.removed(count("removed"))}>−{count("removed")}</span>
    </span>
  );
}
