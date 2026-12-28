import { explain } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import { ProjectIcon } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { projectLink } from "./place.ts";

type Props = {
  project: Project;
  /** Whether its settings are open, and not its conversation */
  inSettings: boolean;
};

export function ProjectHeader({ project, inSettings }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project;
  const { id, name, goal, problem } = project;

  return (
    <>
      <ProjectIcon />
      <div className="who">
        <h1>{name}</h1>
        <p className={problem ? "alert" : "dim"}>
          {problem ? explain(allTexts, problem) : goal || texts.noGoal}
        </p>
      </div>
      <nav className="choices" aria-label={allTexts.tabs.label}>
        <a className="button" href={projectLink(id, inSettings ? "talk" : "settings")}>
          {inSettings ? texts.backToTalk : texts.views.settings}
        </a>
      </nav>
    </>
  );
}
