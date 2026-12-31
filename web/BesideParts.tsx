import { useState, type ReactNode } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import { toProblem } from "./api.ts";
import type { Frame } from "./beside.ts";
import { SavedCard } from "./FileCard.tsx";
import { Offer } from "./parts.ts";
import type { ProjectView } from "./place.ts";
import { useProjectFiles } from "./ProjectFiles.tsx";
import { ProjectPart, titleOf, useListViews } from "./ProjectPart.tsx";
import { ReviewPage } from "./ReviewPage.tsx";
import { Talk, type TalkProps } from "./Talk.tsx";

type Common = Pick<TalkProps, "board" | "overview" | "models" | "settings" | "onChange"> & { frame: Frame };

type PartProps = { project: Project; view: ProjectView; file?: string } & Common;

/** A file of a project, or a list of what there is of it, beside a conversation */
export function ProjectBeside({ project, view, file, board = null, overview, models, onChange, frame }: PartProps) {
  const [files, reloadFiles] = useProjectFiles(project.id);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [offer] = useState(() => new Offer());
  const views = useListViews();
  // Until the list is there, only the name of the file is known.
  const title = file && files && titleOf(view, file, files, overview.chats);
  return frame(
    title,
    <ProjectPart
      {...{ project, view, file, files, views, board, overview, models, offer, problem, onChange }}
      onFiles={reloadFiles}
      onError={(error) => setProblem(toProblem(error))}
    />,
  );
}

type TalkBesideProps = { chat: ChatSummary; project?: Project } & Common;

/** A conversation beside another one */
export function TalkBeside({ chat, project, frame, ...common }: TalkBesideProps) {
  const [problem, setProblem] = useState<Problem | null>(null);
  if (chat.request?.review) {
    return frame(chat.title, <ReviewPage {...common} chat={chat} talking={false} onStart={() => {}} />);
  }
  const talk = {
    ...common,
    chatId: chat.id,
    expertId: chat.request?.expert ?? null,
    project,
    problem,
    onProblem: setProblem,
    onStart: () => {},
    inPane: true,
  };
  return frame(chat.title, project ? <InProject {...talk} project={project} /> : <Talk {...talk} />);
}

/** Knows the results of the project, which the conversation names */
function InProject({ project, ...talk }: TalkProps & { project: Project }): ReactNode {
  const [files, reloadFiles] = useProjectFiles(project.id);
  return (
    <Talk
      {...talk}
      project={project}
      files={files}
      onFiles={reloadFiles}
      renderFile={(saved) => (
        <SavedCard
          key={`${saved.file}:${saved.version}`}
          project={project.id}
          saved={saved}
          files={files}
          onMissing={reloadFiles}
        />
      )}
    />
  );
}
