import { useRef, useState } from "react";
import type { ChatSummary, Expert, ModelOption } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Project, ProjectDraft, ProjectState } from "../shared/projects.ts";
import {
  changeProject,
  createProject,
  deleteProject,
  moveChat,
  setProjectState,
  toProblem,
} from "./api.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { chatLink, homeLink, pageLink, projectLink } from "./place.ts";
import { asText, TextControl, type Format } from "./SettingItem.tsx";

const NOTHING: ProjectDraft = {
  name: "",
  goal: "",
  instructions: "",
  experts: [],
  repositories: [],
  folders: [],
  model: null,
  effort: null,
};

/** Longer than this, a title is a question rather than a name. */
const MAX_NAME = 60;
const nameFrom = (title = "") => (title.length <= MAX_NAME ? title : "");

type Common = { experts: Expert[]; onChange: () => Promise<void> };
type NewProps = Common & {
  /** The conversation that moves into the project */
  from?: ChatSummary;
};

/** The page to create a project */
export function NewProject({ from, experts, onChange }: NewProps) {
  const texts = useTexts();
  const [draft, setDraft] = useState({ ...NOTHING, name: nameFrom(from?.title) });
  const [problem, setProblem] = useState<Problem | null>(null);

  async function create() {
    setProblem(null);
    try {
      const expert = from?.request?.expert;
      // Whoever works on the conversation works on the project, too.
      const experts = [...new Set([...draft.experts, ...(expert ? [expert] : [])])];
      const id = await createProject({ ...draft, experts: draft.experts.length > 0 ? experts : [] });
      if (from) await moveChat(from.id, id);
      await onChange();
      location.hash = from ? chatLink(from.id) : projectLink(id);
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  return (
    <main>
      <div className="column settings">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          {from && <p>{texts.project.from(from.title)}</p>}
          <Fields
            draft={draft}
            experts={experts}
            onChange={async (change) => setDraft((draft) => ({ ...draft, ...change }))}
          />
          <section>
            {problem && <PageProblem problem={problem} />}
            <div className="choices">
              <button type="submit" className="main">
                {texts.project.create}
              </button>
            </div>
          </section>
        </form>
      </div>
    </main>
  );
}

type SettingsProps = Common & { project: Project; models: ModelOption[] };

/** What the user has said about a project. Every change is saved at once. */
export function ProjectSettings({ project, experts, models, onChange }: SettingsProps) {
  const { project: texts, chats: chatTexts, composer, expert: expertTexts } = useTexts();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** What the user has changed, until the project comes back with it */
  const [unsaved, setUnsaved] = useState<Partial<ProjectDraft>>({});
  /** Changes are saved one after the other, so that the last one counts. */
  const saving = useRef(Promise.resolve());

  async function run(work: () => Promise<void>) {
    setProblem(null);
    try {
      await work();
      await onChange();
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  async function change(part: Partial<ProjectDraft>) {
    setUnsaved((now) => ({ ...now, ...part }));
    saving.current = saving.current.then(() => run(() => changeProject(project.id, part)));
    await saving.current;
    setUnsaved((now) => {
      const others = Object.entries(now).filter(([key, value]) => {
        return value !== part[key as keyof ProjectDraft];
      });
      return Object.fromEntries(others);
    });
  }

  const draft = { ...project, ...unsaved };

  const setState = (state: ProjectState) =>
    run(async () => {
      await setProjectState(project.id, state);
      if (state === "archived") location.hash = pageLink("archive");
    });

  const remove = () =>
    run(async () => {
      await deleteProject(project.id);
      location.hash = homeLink;
    });

  return (
    <main>
      <div className="column settings">
        {problem && <PageProblem problem={problem} />}
        {project.problem ? (
          <PageProblem problem={project.problem} />
        ) : (
          <>
            <Fields draft={draft} experts={experts} onChange={change} />
            <section>
              <h2>{texts.model}</h2>
              <p className="small dim">{texts.modelHint}</p>
              <label>
                {composer.model}
                <ModelPicker
                  options={models}
                  value={draft.model ?? ""}
                  noneLabel={expertTexts.usualEffort}
                  onChange={(model) => void change({ model: model || null })}
                />
              </label>
              <EffortPicker
                offered={offeredEfforts(models, draft.model)}
                value={draft.effort}
                noneLabel={expertTexts.usualEffort}
                onChange={(effort) => void change({ effort })}
              />
            </section>
          </>
        )}
        <section>
          <h2>{texts.rest}</h2>
          <p className="small dim">{texts.restHint}</p>
          <div className="choices">
            {project.state === "active" ? (
              <button type="button" onClick={() => void setState("paused")}>
                {texts.pause}
              </button>
            ) : (
              <button type="button" className="main" onClick={() => void setState("active")}>
                {project.state === "archived" ? texts.restore : texts.resume}
              </button>
            )}
            {project.state !== "archived" && (
              <button type="button" onClick={() => void setState("archived")}>
                {texts.archive}
              </button>
            )}
          </div>
        </section>
        <section>
          <h2>{texts.remove}</h2>
          <p className="small dim">{texts.removeHint}</p>
          <div className="choices">
            {deleting ? (
              <>
                <button type="button" className="alert" onClick={() => void remove()}>
                  {texts.confirmRemove}
                </button>
                <button type="button" onClick={() => setDeleting(false)}>
                  {chatTexts.cancel}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setDeleting(true)}>
                {texts.delete}
              </button>
            )}
          </div>
          <small>{texts.folder(project.directory)}</small>
        </section>
      </div>
    </main>
  );
}

function PageProblem({ problem }: { problem: Problem }) {
  return (
    <p className="notice error" role="alert">
      {explain(useTexts(), problem)}
    </p>
  );
}

type FieldsProps = {
  draft: ProjectDraft;
  experts: Expert[];
  onChange: (change: Partial<ProjectDraft>) => Promise<void>;
};

function Fields({ draft, experts, onChange }: FieldsProps) {
  const texts = useTexts().project;
  const { name, goal, instructions, repositories } = draft;

  /** Keeps experts that aren't there at the moment. */
  function choose(id: string, chosen: boolean) {
    const others = draft.experts.filter((each) => each !== id);
    void onChange({ experts: chosen ? [...others, id] : others });
  }

  return (
    <>
      <section>
        <label>
          <b>{texts.name}</b>
          <TextControl
            label={texts.name}
            value={name}
            format={asText}
            required
            placeholder={texts.namePlaceholder}
            onChange={(name) => onChange({ name: (name as string) ?? "" })}
          />
        </label>
        <label>
          <b>{texts.goal}</b>
          <small>{texts.goalHint}</small>
          <TextControl
            label={texts.goal}
            value={goal}
            format={asText}
            multiline
            onChange={(goal) => onChange({ goal: (goal as string) ?? "" })}
          />
        </label>
        <label>
          <b>{texts.instructions}</b>
          <small>{texts.instructionsHint}</small>
          <TextControl
            label={texts.instructions}
            value={instructions}
            format={asText}
            multiline
            onChange={(text) => onChange({ instructions: (text as string) ?? "" })}
          />
        </label>
      </section>
      {experts.length > 0 && (
        <section>
          <h2>{texts.experts}</h2>
          <p className="small dim">{texts.expertsHint}</p>
          <ul className="members">
            {experts.map(({ id, name, description, face }) => (
              <li key={id}>
                <label>
                  <input
                    type="checkbox"
                    checked={draft.experts.includes(id)}
                    onChange={(event) => choose(id, event.target.checked)}
                  />
                  <Face shape={face} />
                  <span>
                    <b>{name}</b>
                    <small>{description}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>{texts.repositories}</h2>
        <p className="small dim">{texts.repositoriesHint}</p>
        <TextControl
          label={texts.repositories}
          value={repositories}
          format={asLines}
          multiline
          onChange={(lines) => onChange({ repositories: (lines as string[]) ?? [] })}
        />
      </section>
    </>
  );
}

const asLines: Format = {
  write: (value) => (value as string[]).join("\n"),
  read: (text) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
};
