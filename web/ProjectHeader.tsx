import type { ChatSummary } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import { GroupFace } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { projectLink } from "./place.ts";
import { needsUser } from "./requests.ts";

type Props = {
  project: Project;
  /** All conversations of the project */
  chats: ChatSummary[];
  /** Whether its settings are open, and not its conversation */
  inSettings: boolean;
};

export function ProjectHeader({ project, chats, inSettings }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project;
  const people = usePeople();
  const { id, name, goal, experts, problem } = project;
  const waiting = chats.filter((chat) => chat.request && needsUser(chat)).length;

  return (
    <>
      <GroupFace shapes={experts.map((expert) => people(expert).shape!)} />
      <div className="who">
        <h1>{name}</h1>
        <p className={problem ? "alert" : "dim"}>
          {problem ? explain(allTexts, problem) : goal || texts.noGoal}
        </p>
      </div>
      <nav className="choices" aria-label={allTexts.tabs.label}>
        {!inSettings && (
          <a className="button show-pane" href={projectLink(id, "requests")}>
            {texts.views.requests}
            {waiting > 0 && <b className="badge">{waiting}</b>}
          </a>
        )}
        <a className="button" href={projectLink(id, inSettings ? "talk" : "settings")}>
          {inSettings ? texts.backToTalk : texts.views.settings}
        </a>
      </nav>
    </>
  );
}
