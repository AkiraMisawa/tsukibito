import type { Project } from "../shared/projects.ts";
import { setProjectState } from "./api.ts";
import { GroupFace } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import { projectLink } from "./place.ts";

type Props = {
  projects: Project[];
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** The projects that are out of the way, and a way to bring them back */
export function ArchivePage({ projects, onChange, onError }: Props) {
  const texts = useTexts().project;
  const people = usePeople();
  const archived = projects.filter(({ state }) => state === "archived");

  async function restore(id: string) {
    await setProjectState(id, "active");
    await onChange();
    location.hash = projectLink(id);
  }

  return (
    <main>
      <div className="column">
        {archived.length === 0 && <p className="dim">{texts.archiveEmpty}</p>}
        <ul className="archive">
          {archived.map(({ id, name, goal, experts }) => (
            <li key={id}>
              <GroupFace shapes={experts.map((expert) => people(expert).shape!)} />
              <a href={projectLink(id)}>
                <b>{name}</b>
                <small className="dim">{goal}</small>
              </a>
              <button
                type="button"
                aria-label={texts.restoreOne(name)}
                onClick={() => void restore(id).catch(onError)}
              >
                {texts.restore}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
