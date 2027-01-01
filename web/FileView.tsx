import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { isDiagram, readDiagram, type ChosenLook, type LookChange } from "../shared/diagram.ts";
import { figuresIn } from "../shared/figures.ts";
import type { Lines } from "../shared/namedFiles.ts";
import { nameOf, OUTSIDE, type FileVersion, type ProjectFile, type ShownFile } from "../shared/projects.ts";
import { isDeck, readSlides } from "../shared/slides.ts";
import {
  changeLook,
  correctFile,
  deleteProjectFile,
  fetchFileVersions,
  fetchProjectFile,
  pinFile,
  projectCopyLink,
  projectPageLink,
  restoreProjectFile,
} from "./api.ts";
import { useAppearance } from "./appearance.ts";
import { useGo } from "./beside.ts";
import { CopyButton } from "./CopyButton.tsx";
import { copy, copyShown, toDocument, type ReadCells } from "./copying.ts";
import { drawDiagram, drawPictures, toPng } from "./pictures.ts";
import { DeleteButton } from "./DeleteButton.tsx";
import type { LookKeeping, Pointing } from "./DiagramView.tsx";
import { FigureContext } from "./figures.ts";
import { useOrigin } from "./fileTexts.ts";
import { HandOver, type Made } from "./HandOver.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { useLooks } from "./looks.ts";
import { NoteText } from "./NoteText.tsx";
import { Origins } from "./Origins.tsx";
import { PageView } from "./PageView.tsx";
import type { AddPart, Offer, Part } from "./parts.ts";
import type { Passage } from "./passages.ts";
import { RewrittenContext, withRewriting } from "./PassageView.tsx";
import { usePeople, writerOf } from "./people.ts";
import { chatLink, projectLink } from "./place.ts";
import { Rewriting } from "./Rewriting.tsx";
import { useUnfinished } from "./unfinished.ts";
import { useOffer } from "./useOffer.ts";

const CodeText = lazy(() => import("./CodeText.tsx"));
const CsvView = lazy(() => import("./CsvView.tsx"));
const DiagramView = lazy(() => import("./DiagramView.tsx"));
const FileDifference = lazy(() => import("./FileDifference.tsx"));
const SheetView = lazy(() => import("./SheetView.tsx"));
const SlidesView = lazy(() => import("./SlidesView.tsx"));
const SheetDifference = lazy(() => import("./SheetDifference.tsx"));

const MAX_PLACES = 10;

type Props = {
  project: string;
  file: string;
  /** What the list says about it. Not set if the list has yet to load, or if the file is gone */
  known: ProjectFile | undefined;
  /** All files of the project. undefined until they are there */
  files: ProjectFile[] | undefined;
  /** All conversations of the project */
  chats: ChatSummary[];
  /** Gets what the user could add to the next message. */
  offer: Offer;
  /** Adds something to it. Not set while the user can't write one */
  onAdd?: AddPart;
  /** What it is about so far, and how to change that while the user stays here */
  added: Part[];
  onPoint: (parts: Part[], goesOn: boolean) => void;
  onTakeOut: (part: Part) => void;
  /** Loads the list again. */
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** What was loaded together, so that a text never stands below the number of another version */
type Loaded = {
  versions: FileVersion[];
  /** The number of the version */
  version: number;
  shown: ShownFile;
  /** The version before, if they are compared */
  before: ShownFile | null;
};

type Begun = { passage: Passage | "all"; loaded: Loaded };

/** One file of a project, to read, to correct and to add to a message */
export function FileView(props: Props) {
  const { project, file, known, files, chats, offer, onAdd, added, onPoint, onTakeOut, onChange, onError } = props;
  const { project: texts, figure: figureTexts, memoryPart } = useTexts();
  const language = useLanguage();
  const appearance = useAppearance();
  const { looks } = useLooks();
  const go = useGo();
  const origin = useOrigin();
  const people = usePeople();
  const rewritten = `${project} rewritten ${file}`;
  /** What the user is rewriting. Until that ends, what they began with stays, so that nobody's change is lost unseen */
  const { value: begun, set: begin, finish } = useUnfinished<Begun | null>(rewritten, null);
  const writing = begun?.passage ?? null;
  const [loaded, setLoaded] = useState(begun?.loaded ?? null);
  /** The number of an earlier version. null for the newest one, also when there is a newer one later */
  const [chosen, setChosen] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  /** When the user has saved something here, for spreadsheets */
  const [own] = useState(() => new Set<string>());
  const view = useRef<HTMLDivElement>(null);
  /** The looks that the user has chosen are saved one after the other, so that the last one stays. */
  const savedLook = useRef(Promise.resolve());

  async function load(): Promise<Loaded> {
    const versions = await fetchFileVersions(project, file);
    const version = chosen ?? versions[0]!.version;
    const [shown, before] = await Promise.all([
      fetchProjectFile(project, file, version),
      comparing && version > 1 ? fetchProjectFile(project, file, version - 1) : null,
    ]);
    return { versions, version, shown, before };
  }

  // Reads it again when it has changed.
  useEffect(() => {
    if (writing) return;
    let current = true;
    load().then(
      (loaded) => current && setLoaded(loaded),
      (error) => current && onError(error),
    );
    return () => {
      current = false;
    };
  }, [project, file, known?.updatedAt, chosen, comparing, writing]);

  async function remove() {
    try {
      await deleteProjectFile(project, file);
      await onChange();
      // The user may have opened something else meanwhile.
      if (view.current || location.hash === projectLink(project, "files", file)) go(projectLink(project, "files"));
    } catch (error) {
      onError(error);
    }
  }

  async function pin() {
    try {
      await pinFile(project, file, !known!.pinned);
      await onChange();
    } catch (error) {
      onError(error);
    }
  }

  function saveLook(change: LookChange): Promise<void> {
    const save = async () => {
      await changeLook(project, file, change);
      await onChange();
    };
    savedLook.current = savedLook.current.then(save).catch(onError);
    return savedLook.current;
  }

  async function restore(version: number) {
    try {
      await restoreProjectFile(project, file, version);
      await onChange();
      setChosen(null);
      setComparing(false);
    } catch (error) {
      onError(error);
    }
  }

  async function rewrite(text: string): Promise<boolean> {
    try {
      await correctFile(project, file, text, loaded!.versions[0]!.updatedAt);
      await onChange();
      setLoaded(await load());
      finish();
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  }

  const hasSlides = (text: string) => isDeck(file) && readSlides(text).slides.length > 0;

  /** What others get who can't open such a file. Empty if they can, or if there is nothing to see */
  function madeOf(text: string): Made[] {
    const [place, seen] = [{ project, file, at }, { language, appearance, looks }];
    if (/\.md$/i.test(file)) {
      const makePage = async () => {
        await drawPictures(view.current!);
        return new Blob([toDocument(known?.title ?? file, copyShown(view.current!, ""))]);
      };
      const makeDocument = async () => (await import("./word.ts")).toWord(text, place, seen);
      return [{ kind: "asDocument", make: makeDocument }, { kind: "asPage", make: makePage }];
    }
    if (hasSlides(text)) {
      const makeSlides = async () => (await import("./powerpoint.ts")).toPowerPoint(text, place, seen);
      const makePaper = async () => (await import("./paper.tsx")).toPdf(text, place, seen);
      const slides: Made = { kind: "asSlides", make: makeSlides };
      return window.desktop ? [slides, { kind: "asPaper", make: makePaper }] : [slides];
    }
    if (!isDiagram(file) || readDiagram(text).diagram.stages.length === 0) return [];
    const make = async () => toPng(await drawDiagram(view.current!.querySelector<HTMLElement>(".diagram")!));
    return [{ kind: "asPicture", make }];
  }

  function list(places: string[]): string {
    const named = places.slice(0, MAX_PLACES).join(", ");
    const more = places.length - MAX_PLACES;
    return more > 0 ? texts.origin.andMore(named, more) : named;
  }

  /** Tells of a part in which file it is, and whose. null if nothing can be added to a message */
  function describePlace({ versions, version, before }: Loaded): Pick<Part, "file" | "writer"> | null {
    // What stands in an earlier version may be gone.
    if (!onAdd || writing || before || version !== versions[0]!.version) return null;
    return { file: { path: file, title: known?.title ?? file }, writer: writerOf(versions, chats, people) };
  }

  const place = loaded && describePlace(loaded);
  const select = useOffer({ offer, place, text: loaded?.shown.text, view });

  if (!loaded) return null;
  const { versions, version, shown, before } = loaded;
  const newest = versions[0]!;
  const about = versions.find((each) => each.version === version)!;
  const source = chats.find(({ id }) => id === about.chatId);
  const linkTo = (other: string) => projectLink(project, "files", other);
  const isSheet = /\.xlsx$/i.test(file);
  /** Whether a web page runs. To compare or to rewrite it, its text is shown */
  const isRunning = /\.html?$/i.test(file) && shown.text !== null && !before && writing !== "all";
  const isDrawn = (isDiagram(file) || isDeck(file)) && shown.text !== null && !before && writing !== "all";
  const isShown = isSheet || shown.text !== null;
  const canRewrite = version === newest.version && !before && !isSheet && Boolean(shown.text) && !shown.cut;
  // What a report draws from other files. Whoever has written it may have saved those right after it.
  const isReport = (/\.md$/i.test(file) || isDeck(file)) && version === newest.version && !before;
  const drawn = new Set(isReport ? figuresIn(shown.text ?? "", file).map((figure) => figure.file) : []);
  const sources = (files ?? []).filter((each) => drawn.has(each.file));
  const newer = sources
    .filter(({ updatedAt }) => updatedAt > newest.updatedAt)
    .filter(({ readAgain, chatId }) => readAgain || chatId !== newest.chatId)
    .map((each) => nameOf(each.file))
    .join(", ");
  const addedHere = added.filter((part) => part.file.path === file);
  const content = (
    <Content
      file={file}
      text={shown.text ?? ""}
      cut={shown.cut}
      linkTo={linkTo}
      rewritable={canRewrite}
      onSelect={select}
      title={known?.title}
      look={known?.look}
      keeping={{
        save: saveLook,
        others: (files ?? []).filter((each) => each.file !== file && isDiagram(each.file)),
        onError,
      }}
      pointing={
        place
          ? {
              lines: addedHere.map(({ text }) => text),
              add: (things, goesOn) => onPoint(things.map((thing) => ({ ...place, ...thing })), goesOn),
              takeOut: (line) => onTakeOut(addedHere.find(({ text }) => text === line)!),
            }
          : undefined
      }
    />
  );
  /** Without what the user chooses with */
  const copied = () => (isDrawn && view.current!.querySelector(".diagram-frame, .slides-all")) || view.current!;
  const at = version === newest.version ? null : about.updatedAt;
  /** null if only a part of it is here */
  const whole = shown.cut ? null : shown.text;
  const print = async () => (await import("./paper.tsx")).printSlides(shown.text!, { project, file, at }, { language, appearance, looks });
  const stamp = (files ?? []).map(({ updatedAt }) => updatedAt).join();
  const rewriting = {
    place: `${rewritten} text`,
    text: shown.text!,
    label: known?.title ?? file,
    isOutdated: known !== undefined && known.updatedAt !== newest.updatedAt,
    onSave: rewrite,
    onCancel: finish,
    onAdd: place ? (text: string) => onAdd!({ ...place, text }) : undefined,
  };

  return (
    <>
      <div className="file-bar">
        <div className="choices">
          {versions.length > 1 ? (
            <select
              aria-label={texts.versions}
              value={version}
              disabled={writing !== null}
              onChange={({ target }) => {
                const number = Number(target.value);
                setChosen(number === newest.version ? null : number);
              }}
            >
              {versions.map((each) => (
                <option key={each.version} value={each.version}>
                  {`${texts.version(each.version)} · ${origin(each)}`}
                </option>
              ))}
            </select>
          ) : (
            <small>{origin(about)}</small>
          )}
          {versions.some((each) => each.version === version - 1) && isShown && (
            <button
              type="button"
              className="plain"
              aria-pressed={comparing}
              disabled={writing !== null}
              onClick={() => setComparing(!comparing)}
            >
              {texts.compare}
            </button>
          )}
        </div>
        <div className="choices">
          {canRewrite && (
            <button
              type="button"
              className="plain"
              disabled={writing !== null}
              onClick={() => begin({ passage: "all", loaded })}
            >
              {memoryPart.rewrite}
            </button>
          )}
          {known?.kind === "files" && project !== OUTSIDE && (
            <button type="button" className="plain" onClick={() => void pin()}>
              {known.pinned ? texts.adding.unpin : texts.adding.pin}
            </button>
          )}
          {source && (
            <a className="plain" href={chatLink(source.id)}>
              {texts.seeSource}
            </a>
          )}
          <a
            className="plain"
            href={projectCopyLink(project, file, version)}
            download={file.split("/").at(-1)}
          >
            {texts.save}
          </a>
          {!before && !writing && (
            <HandOver
              project={project}
              file={file}
              version={version}
              made={whole === null ? [] : madeOf(whole)}
              onPrint={whole !== null && !window.desktop && hasSlides(whole) ? print : undefined}
              onError={onError}
            />
          )}
          <DeleteButton onDelete={remove} />
        </div>
        {isShown && !isRunning && (
          <CopyButton
            label={texts.copyShown}
            copy={async () => {
              await drawPictures(view.current!);
              copy(copyShown(copied(), (!before && shown.text) || view.current!.innerText));
            }}
            onError={onError}
          />
        )}
        {version < newest.version && (
          <p className="choices">
            {texts.earlier(version, newest.version)}
            <button type="button" className="plain" onClick={() => void restore(version)}>
              {texts.bringBack}
            </button>
          </p>
        )}
      </div>
      {!isSheet && version === newest.version && newest.origins && (
        <Origins project={project} file={file} onRead={onChange} />
      )}
      {sources.map(
        ({ file, origins }) =>
          origins && (
            <Origins
              key={file}
              project={project}
              file={file}
              sheets={origins.flatMap(({ sheet }) => sheet ?? [])}
              onRead={onChange}
            />
          ),
      )}
      {newer && (
        <div className="notice choice">
          <div>{figureTexts.newer(newer)}</div>
          {place && (
            <button type="button" onClick={() => onAdd!({ ...place, text: "" }, figureTexts.request(newer))}>
              {figureTexts.renew}
            </button>
          )}
        </div>
      )}
      {about.mayMiss && <p className="notice">{texts.origin.mayMiss(list(about.mayMiss))}</p>}
      {!isRunning && (shown.cut || before?.cut) && <p className="notice">{texts.cut}</p>}
      {!isShown && <p>{texts.notText}</p>}
      <div className={isRunning || (isSheet && !before) ? "filling" : isDrawn ? undefined : "assistant"} ref={view}>
        {isSheet ? (
          <Suspense>
            {before ? (
              <SheetDifference project={project} file={file} version={version} updatedAt={about.updatedAt} />
            ) : (
              <SheetView
                key={version === newest.version ? "newest" : version}
                project={project}
                file={file}
                earlier={version === newest.version ? null : version}
                updatedAt={about.updatedAt}
                hasOrigins={Boolean(newest.origins)}
                own={own}
                onSelect={select}
                onChange={onChange}
                onError={onError}
              />
            )}
          </Suspense>
        ) : isRunning ? (
          <PageView
            key={`${version} ${about.updatedAt}`}
            address={projectPageLink(project, file, version)}
            title={known?.title ?? file}
            onSelect={select}
          />
        ) : (
          shown.text !== null &&
          (writing === "all" ? (
            <Rewriting {...rewriting} required />
          ) : before === null ? (
            <FigureContext value={{ project, file, at, stamp, onSelect: select }}>
              <RewrittenContext
                value={{ ...rewriting, writing, onBegin: (passage) => begin({ passage, loaded }) }}
              >
                {content}
              </RewrittenContext>
            </FigureContext>
          ) : before.text === null ? (
            <p>{texts.notComparable}</p>
          ) : (
            <Suspense fallback={content}>
              <FileDifference file={file} before={before.text} after={shown.text} linkTo={linkTo} />
            </Suspense>
          ))
        )}
      </div>
    </>
  );
}

type ContentProps = {
  file: string;
  text: string;
  cut: boolean;
  linkTo: (file: string) => string;
  rewritable: boolean;
  onSelect: (read: ReadCells) => void;
  /** Of a diagram: what to call it, how the user wants to see it, and what keeps that */
  title?: string;
  look?: ChosenLook;
  keeping?: LookKeeping;
  /** What the user says something about in it */
  pointing?: Pointing;
  /** Marks them in the text as it is written, because whoever goes to a line wants to see it so */
  lines?: Lines;
};

/** The text of a file as the app shows its kind */
export function Content(props: ContentProps) {
  const { file, text, cut, linkTo, rewritable, onSelect, title, look, keeping, pointing, lines } = props;
  const code = (
    <Suspense>
      <CodeText name={file} text={text} lines={lines} />
    </Suspense>
  );
  if (lines) return code;
  if (/\.md$/i.test(file)) {
    return <NoteText text={text} file={file} linkTo={linkTo} around={rewritable ? withRewriting : undefined} />;
  }
  if (/\.[ct]sv$/i.test(file)) {
    return (
      <Suspense>
        <CsvView text={text} cut={cut} onSelect={onSelect} />
      </Suspense>
    );
  }
  if (isDeck(file)) {
    return (
      <Suspense>
        <SlidesView text={text} rewritable={rewritable} />
      </Suspense>
    );
  }
  if (isDiagram(file)) {
    return (
      <Suspense>
        <DiagramView text={text} title={title ?? nameOf(file)} look={look} keeping={keeping} pointing={pointing} />
      </Suspense>
    );
  }
  return code;
}
