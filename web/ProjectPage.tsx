import { useMemo, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Project, SavedFile } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { toProblem } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { Face } from "./Face.tsx";
import { SavedCard } from "./FileCard.tsx";
import { FileView } from "./FileView.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { chatLink, pageLink, projectLink, type ProjectView } from "./place.ts";
import { FileList, useProjectFiles } from "./ProjectFiles.tsx";
import { ProjectTasks } from "./ProjectTasks.tsx";
import { byUrgency, describePullRequest, stateOf } from "./requests.ts";
import { Tabs } from "./Tabs.tsx";
import { Talk, type TalkProps } from "./Talk.tsx";
import { ProjectTriggers } from "./Triggers.tsx";
import { formatSpent, spent } from "./usageTable.ts";
import type { Board } from "./useBoard.ts";
import type { OpenChats } from "./useOpenChats.ts";

/** What has ended before is folded away */
const MAX_DONE = 10;
/** What can stand beside the conversation. The first one does if nothing else is chosen */
const LISTS = ["requests", "tasks", "files", "triggers"] as const;

type Props = {
  project: Project;
  view: ProjectView;
  /** The open one of what the project keeps */
  file?: string;
  open: OpenChats;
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
  const { project, view, file, open, limit, usage, board, problem, onProblem, ...rest } = props;
  const texts = useTexts().project;
  const people = usePeople();
  const [paneProblem, setPaneProblem] = useState<Problem | null>(null);
  /** Whether an open file takes the whole width */
  const [wide, setWide] = useState(false);
  const { chats } = rest.overview;
  const own = useMemo(() => chats.filter((chat) => chat.project === project.id), [chats, project]);
  const [files, reloadFiles] = useProjectFiles(project.id);
  const request = own.find(({ id }) => id === open.request);
  const shownFile = files?.find((each) => each.file === file);
  const back = projectLink(project.id, file ? "files" : "requests");
  const title = request?.title ?? shownFile?.title ?? file;
  const list = LISTS.find((each) => each === view) ?? LISTS[0];
  const nothingOpen = !request && (view === "talk" || view === "new");
  const reading = !request && file !== undefined;
  const look = [nothingOpen && "tucked", reading && "reading", reading && wide && "whole"];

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
          inPane
          problem={paneProblem}
          onProblem={setPaneProblem}
        />
      );
    }
    const report = (error: unknown) => setPaneProblem(toProblem(error));
    return (
      <div className="scroll">
        {paneProblem && <PaneProblem problem={paneProblem} />}
        {file ? (
          <FileView
            key={file}
            project={project.id}
            file={file}
            known={shownFile}
            chats={own}
            onChange={reloadFiles}
            onError={report}
          />
        ) : list === "files" ? (
          <FileList project={project} files={files} onChange={rest.onChange} onError={report} />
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
          <RequestList chats={own} talkId={open.talk} />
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
          besideId={open.request}
          heading={limit !== undefined && <Load chats={chats} limit={limit} usage={usage} />}
          problem={problem}
          onProblem={onProblem}
        />
      </div>
      <aside
        className={["half panel pane", ...look].filter(Boolean).join(" ")}
        aria-label={texts.pane}
      >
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
              <a className="plain" href={back}>
                {texts.back}
              </a>
              {request && <Face shape={people(request.request!.expert).shape} state={stateOf(request)} />}
              <h2 title={title}>{title}</h2>
              {reading && <WidthButton wide={wide} onChange={setWide} />}
            </>
          )}
          <a
            className="plain close-pane"
            href={open.talk ? chatLink(open.talk) : projectLink(project.id, "new")}
          >
            {texts.close}
          </a>
        </header>
        {renderPane()}
      </aside>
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
  const count = (state: string) => chats.filter(({ request }) => request?.state === state).length;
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
            {texts.spent(formatSpent(spent(usage), allTexts, language))}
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
      className="round widen"
      aria-label={label}
      title={label}
      onClick={() => onChange(!wide)}
    >
      <svg viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true">
        <path d={wide ? "M7.5 2.5v5h-5M10.5 15.5v-5h5" : "M10.5 3H15v4.5M7.5 15H3v-4.5"} />
      </svg>
    </button>
  );
}

type RequestListProps = {
  /** All conversations of the project */
  chats: ChatSummary[];
  /** The one beside the list */
  talkId: string | null;
};

function RequestList({ chats, talkId }: RequestListProps) {
  const { project: texts, states } = useTexts();
  const requests = byUrgency(chats.filter(({ request }) => request));
  const others = chats.filter(({ id, request }) => !request && id !== talkId);
  const groups = [...Map.groupBy(requests, ({ request }) => request!.state)];

  return (
    <>
      {requests.length === 0 && <p className="dim small">{texts.noRequests}</p>}
      {groups.map(([state, chats]) => (
        <section key={state}>
          <h2>
            {states[state]} <span className="dim">{chats.length}</span>
          </h2>
          <Rows chats={state === "done" ? chats.slice(0, MAX_DONE) : chats} />
          {state === "done" && chats.length > MAX_DONE && (
            <details>
              <summary>{texts.older(chats.length - MAX_DONE)}</summary>
              <Rows chats={chats.slice(MAX_DONE)} />
            </details>
          )}
        </section>
      ))}
      {others.length > 0 && (
        <details>
          <summary>{texts.talks(others.length)}</summary>
          <Rows chats={others} />
        </details>
      )}
    </>
  );
}

function Rows({ chats }: { chats: ChatSummary[] }) {
  const allTexts = useTexts();
  const texts = allTexts.project;
  const language = useLanguage();
  const people = usePeople();
  return (
    <ul>
      {chats.map((chat) => {
        const { id, title, updatedAt, request } = chat;
        const { name, shape } = people(request?.expert);
        return (
          <li key={id}>
            <a className="item with-face" href={chatLink(id)}>
              <Face shape={shape} state={stateOf(chat)} />
              <span>
                <b>{title}</b>
                <small>{texts.writtenBy(name, formatMoment(updatedAt, language))}</small>
                {request?.problem && (
                  <small className="alert">{explain(allTexts, request.problem)}</small>
                )}
                {request?.pullRequests.map((each) => (
                  <small key={each.url} className={each.needsWork ? "alert" : undefined}>
                    {describePullRequest(each, allTexts)}
                  </small>
                ))}
              </span>
              {request?.unread && <i className="dot" role="img" aria-label={texts.news.fresh(1)} />}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
