import type { Project } from "../shared/projects.ts";
import { setProjectState } from "./api.ts";
import { useTexts } from "./language.ts";

type Props = {
  project: Project;
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** Stands in place of the input while nothing goes on in a project */
export function ProjectPause({ project: { id, state }, onChange, onError }: Props) {
  const texts = useTexts().project;
  const archived = state === "archived";
  return (
    <div className="pause">
      <p>{archived ? texts.archived : texts.paused}</p>
      <button
        type="button"
        className="main"
        onClick={() => void setProjectState(id, "active").then(onChange).catch(onError)}
      >
        {archived ? texts.restore : texts.resume}
      </button>
    </div>
  );
}
