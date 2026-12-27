import { useMemo, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { toProblem } from "./api.ts";
import { Face } from "./Face.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { pageLink, projectLink, type ProjectView } from "./place.ts";
import { FileList, FileView, useProjectFiles } from "./ProjectFiles.tsx";
import { ProjectTasks } from "./ProjectTasks.tsx";
import { initialListView, RequestList } from "./RequestList.tsx";
import { stateOf } from "./requests.ts";
import { Tabs } from "./Tabs.tsx";
import { Talk, type TalkProps } from "./Talk.tsx";
import { ProjectTriggers } from "./Triggers.tsx";
import { formatSpent, spent } from "./usageTable.ts";
import type { Board } from "./useBoard.ts";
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
  const { project, view, file, open, paneOpen, limit, usage, board, ...others } = props;
  const { problem, onProblem, ...rest } = others;
  const texts = useTexts().project;
  const people = usePeople();
  const [paneProblem, setPaneProblem] = useState<Problem | null>(null);
  const [listView, setListView] = useState(initialListView);
  const { chats } = rest.overview;
  const own = useMemo(() => chats.filter((chat) => chat.project === project.id), [chats, project]);
  const [files, reloadFiles] = useProjectFiles(project.id);
  const request = own.find(({ id }) => id === open.request);
  const shownFile = files?.find((each) => each.file === file);
  const back = projectLink(project.id, file ? "files" : "requests");
  const title = request?.title ?? shownFile?.title ?? file;
  const list = LISTS.find((each) => each === view) ?? LISTS[0];

  function renderPane() {
    if (request) {
      return (
        <Talk
          {...rest}
          key={request.id}
          chatId={request.id}
          expertId={request.request!.expert}
          project={project}
          inPane
          problem={paneProblem}
          onProblem={setPaneProblem}
          files={files?.filter(({ kind, chatId }) => kind === "files" && chatId === request.id)}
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
            onDelete={reloadFiles}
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
          besideId={paneOpen ? open.request : null}
          heading={limit !== undefined && <Load chats={chats} limit={limit} usage={usage} />}
          problem={problem}
          onProblem={onProblem}
        />
      </div>
      {paneOpen && (
        <aside className={!request && file ? "half panel pane reading" : "half panel pane"} aria-label={texts.pane}>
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
              </>
            )}
          </header>
          {renderPane()}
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
