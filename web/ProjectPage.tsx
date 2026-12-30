import { useMemo, useRef, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { stateOf } from "../shared/chatState.ts";
import { isDiagram } from "../shared/diagram.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { ATTACHED, nameOf, type Project, type SavedFile } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { toProblem } from "./api.ts";
import { Edge } from "./Edge.tsx";
import { ExpertNote } from "./ExpertNote.tsx";
import { Face } from "./Face.tsx";
import { SavedCard } from "./FileCard.tsx";
import { FileView } from "./FileView.tsx";
import { InPlace, lastOf } from "./InPlace.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { OfferButton } from "./PartList.tsx";
import { Offer, type AddPart, type Part } from "./parts.ts";
import { usePeople } from "./people.ts";
import { chatLink, noteLink, pageLink, projectLink, readGivenPlace, readNotePlace, type ProjectView } from "./place.ts";
import { FileList, initialFileListView, useProjectFiles } from "./ProjectFiles.tsx";
import { ProjectTasks } from "./ProjectTasks.tsx";
import { initialListView, RequestList } from "./RequestList.tsx";
import { SentView } from "./SentView.tsx";
import { Tabs } from "./Tabs.tsx";
import { TitleField } from "./TitleField.tsx";
import { Talk, type TalkProps } from "./Talk.tsx";
import { ProjectTriggers } from "./Triggers.tsx";
import { formatSpent, spent } from "./usageTable.ts";
import type { Board } from "./useBoard.ts";
import { useAbout } from "./useAbout.ts";
import { useEscapeFrom } from "./useEscape.ts";
import { useNarrow } from "./useNarrow.ts";
import type { OpenChats } from "./useOpenChats.ts";

/** What can stand beside the conversation. The first one does if nothing else is chosen */
const LISTS = ["requests", "tasks", "files", "triggers"] as const;

type Props = {
  project: Project;
  view: ProjectView;
  /** The open one of what the project keeps */
  file?: string;
  open: OpenChats;
  /** Whether the pane beside the conversation is open */
  paneOpen: boolean;
  /** Called when the user goes on in the conversation. */
  onTalk: () => void;
  /** How many requests can be in progress at once. Not set if the settings can't be read */
  limit?: number;
  /** What it used in this month */
  usage: PricedUsage[];
  /** null until the tasks are loaded */
  board: Board | null;
} & Pick<
  TalkProps,
  "overview" | "models" | "settings" | "problem" | "onProblem" | "onStart" | "onChange"
>;

/** The conversation about a project, and beside it one request, all requests, the tasks or the files */
export function ProjectPage(props: Props) {
  const { project, view, file, open, paneOpen, onTalk, limit, usage, board, ...others } = props;
  const { problem, onProblem, ...rest } = others;
  const { project: texts, parts: partTexts } = useTexts();
  const people = usePeople();
  const [paneProblem, setPaneProblem] = useState<Problem | null>(null);
  const [listView, setListView] = useState(initialListView);
  const [fileListView, setFileListView] = useState(initialFileListView);
  /** Whether an open file takes the whole width */
  const [wide, setWide] = useState(false);
  /** The thread that the user gives another title */
  const [renamed, setRenamed] = useState<string | null>(null);
  const [offer] = useState(() => new Offer());
  const add = useRef<AddPart>(null);
  const { chats } = rest.overview;
  const own = useMemo(() => chats.filter((chat) => chat.project === project.id), [chats, project]);
  const [files, reloadFiles] = useProjectFiles(project.id);
  const request = own.find(({ id }) => id === open.request);
  const shownFile = files?.find((each) => each.file === file);
  const list = LISTS.find((each) => each === view) ?? LISTS[0];
  const reading = !request && file !== undefined;
  const note = view === "knowledge" && file ? readNotePlace(file) : undefined;
  /** What the project uses where the user has it, if that is open */
  const given = view === "files" && file ? readGivenPlace(file) : null;
  const isSent = view === "files" && file !== undefined && file.startsWith(ATTACHED);
  /** The thread that was in the pane before the file */
  const [before, setBefore] = useState<string | null>(null);
  if (!reading && before !== (request?.id ?? null)) setBefore(request?.id ?? null);
  const thread = chats.find(({ id }) => id === (note ? note.thread : reading && before));
  const back = thread?.request ? chatLink(thread.id) : projectLink(project.id, file ? "files" : "requests");
  const noted = chats.flatMap(({ notes = [] }) => notes.flatMap(({ used, learnt }) => [...used, ...learnt]));
  const known = noted.findLast((each) => each.expert === note?.expert && each.file === note.file);
  const title = request?.title ?? known?.title ?? shownFile?.title ?? note?.file ?? (given !== null ? lastOf(given) : isSent ? nameOf(file) : file);
  /** Whether the file hides the message field, in which the user adds something from it otherwise */
  const isCovered = useNarrow(1240) || wide;
  /** Whether what is open can be put into a message */
  const canAdd = paneOpen && reading && given === null && !isSent;
  /** What the user writes in the conversation. See `place` in Talk */
  const message = useAbout(open.talk ?? project.id);
  const added = message.about.parts.filter((part) => part.file.path === file);
  const look = !reading ? "" : wide ? "reading whole" : "reading";
  const pane = useRef<HTMLElement>(null);
  useEscapeFrom(pane, reading && paneOpen ? back : null);

  /** The conversation may be hidden behind the file. */
  function addPart(part: Part | null, proposal?: string) {
    setWide(false);
    onTalk();
    add.current!(part, proposal);
  }

  /** While the user points at more, the file stays where it hides the message field. */
  function point(parts: Part[], goesOn: boolean) {
    message.add(...parts);
    if (goesOn && !isCovered) add.current!(null);
  }

  const report = (error: unknown) => setPaneProblem(toProblem(error));

  const renderFile = (saved: SavedFile) => (
    <SavedCard
      key={`${saved.file}:${saved.version}`}
      project={project.id}
      saved={saved}
      files={files}
      onMissing={reloadFiles}
    />
  );

  function renderPane() {
    if (request) {
      return (
        <Talk
          {...rest}
          key={request.id}
          chatId={request.id}
          expertId={request.request!.expert}
          project={project}
          renderFile={renderFile}
          files={files}
          inPane
          problem={paneProblem}
          onProblem={setPaneProblem}
        />
      );
    }
    return (
      <div className="scroll">
        {paneProblem && <PaneProblem problem={paneProblem} />}
        {note ? (
          <ExpertNote
            key={file}
            note={note}
            chats={chats}
            linkTo={(other) => noteLink({ ...note, file: other }, thread)}
            onError={report}
          />
        ) : given !== null ? (
          <InPlace key={file} project={project.id} place={given} onFiles={reloadFiles} onError={report} />
        ) : isSent ? (
          <SentView
            key={file}
            project={project.id}
            file={file}
            chats={own}
            onFiles={reloadFiles}
            onError={report}
          />
        ) : file ? (
          <FileView
            key={file}
            project={project.id}
            file={file}
            known={shownFile}
            files={files}
            chats={own}
            offer={offer}
            onAdd={project.state === "active" ? addPart : undefined}
            added={added}
            onPoint={point}
            onTakeOut={message.takeOut}
            onChange={reloadFiles}
            onError={report}
          />
        ) : list === "files" ? (
          <FileList
            key={project.id}
            project={project}
            files={files}
            chats={own}
            view={fileListView}
            onViewChange={setFileListView}
            onFiles={reloadFiles}
            onChange={rest.onChange}
          />
        ) : list === "tasks" ? (
          board && (
            <ProjectTasks
              project={project.id}
              board={board}
              onChange={rest.onChange}
              onError={report}
            />
          )
        ) : list === "triggers" ? (
          <ProjectTriggers
            project={project}
            overview={rest.overview}
            models={rest.models?.options ?? []}
            onChange={rest.onChange}
            onError={report}
          />
        ) : (
          <RequestList
            project={project}
            chats={own}
            files={files}
            talkId={open.talk}
            view={listView}
            onViewChange={setListView}
            onChange={rest.onChange}
            onError={report}
          />
        )}
      </div>
    );
  }

  return (
    <div className="with-panel">
      <div className="half">
        <Talk
          {...rest}
          key={open.talk ?? "new"}
          chatId={open.talk}
          expertId={null}
          project={project}
          renderFile={renderFile}
          files={files}
          besideId={paneOpen ? open.request : null}
          heading={limit !== undefined && <Load chats={chats} limit={limit} usage={usage} />}
          problem={problem}
          onProblem={onProblem}
          offer={canAdd ? offer : undefined}
          addRef={add}
          onFiles={reloadFiles}
        />
      </div>
      {paneOpen && (
        <aside className={`half panel pane ${look}`} aria-label={texts.pane} ref={pane}>
          <Edge of={reading ? "file" : "pane"} />
          <header>
            {title === undefined ? (
              <Tabs
                label={texts.pane}
                tabs={LISTS.map((each) => ({
                  label: texts.views[each],
                  link: projectLink(project.id, each),
                  current: each === list,
                }))}
              />
            ) : (
              <>
                <a className="plain" href={back} title={reading ? `${texts.back} (Esc)` : undefined}>
                  {texts.back}
                </a>
                {request && <Face shape={people(request.request!.expert).shape} state={stateOf(request)} />}
                {request?.id === renamed && request ? (
                  <TitleField
                    key={request.id}
                    chat={request}
                    onChange={rest.onChange}
                    onClose={() => setRenamed((id) => (id === request.id ? null : id))}
                    onError={report}
                  />
                ) : (
                  <h2 title={title}>
                    {request ? (
                      <button type="button" title={texts.naming.rename(title)} onClick={() => setRenamed(request.id)}>
                        {title}
                      </button>
                    ) : (
                      title
                    )}
                  </h2>
                )}
                {reading && <WidthButton wide={wide} onChange={setWide} />}
              </>
            )}
          </header>
          {renderPane()}
          {canAdd && isCovered && (
            <p className="offer-bar dim small">
              {isDiagram(file!) && added.length > 0 ? (
                <>
                  {partTexts.count(added.length)}
                  <button type="button" onClick={() => addPart(null)}>
                    {partTexts.write}
                  </button>
                </>
              ) : (
                <>
                  {partTexts.add}
                  <OfferButton offer={offer} onAdd={addPart} />
                </>
              )}
            </p>
          )}
        </aside>
      )}
    </div>
  );
}

function PaneProblem({ problem }: { problem: Problem }) {
  return (
    <p className="notice error" role="alert">
      {explain(useTexts(), problem)}
    </p>
  );
}

type LoadProps = { chats: ChatSummary[]; limit: number; usage: PricedUsage[] };

/** How much is in progress on this computer, which all projects share, and what this one has used */
function Load({ chats, limit, usage }: LoadProps) {
  const allTexts = useTexts();
  const texts = allTexts.project.load;
  const language = useLanguage();
  // Whoever waits for those who help leaves the room to them.
  const own = chats.flatMap(({ request }) => (request && !request.waitsForParts ? request : []));
  const count = (state: string) => own.filter((request) => request.state === state).length;
  const working = count("working");
  const queued = count("queued");
  return (
    <p className="load">
      <span className="slots" aria-hidden="true">
        {Array.from({ length: Math.max(limit, working) }, (_, index) => (
          <i key={index} className={index < working ? "on" : undefined} />
        ))}
      </span>
      {texts.working(working, limit)}
      {queued > 0 && ` · ${texts.queued(queued)}`}
      {usage.length > 0 && (
        <>
          {" · "}
          <a href={pageLink("usage")}>
            {texts.spent(formatSpent(spent(usage), allTexts, language, "rough"))}
          </a>
        </>
      )}
    </p>
  );
}

type WidthProps = { wide: boolean; onChange: (wide: boolean) => void };

function WidthButton({ wide, onChange }: WidthProps) {
  const texts = useTexts().project;
  const label = wide ? texts.showTalk : texts.widen;
  return (
    <button
      type="button"
      className="icon widen"
      aria-label={label}
      title={label}
      onClick={() => onChange(!wide)}
    >
      <svg viewBox="0 0 18 18" width="16" height="16" fill="none" aria-hidden="true">
        <path d={wide ? "M7.5 2.5v5h-5M10.5 15.5v-5h5" : "M10.5 3H15v4.5M7.5 15H3v-4.5"} />
      </svg>
    </button>
  );
}
