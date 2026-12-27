import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Expert, ModelOption } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import type { Project, ProjectDraft, ProjectState } from "../shared/projects.ts";
import { changeProject, deleteProject, setProjectState, toProblem } from "./api.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { EntryList } from "./EntryList.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { homeLink, pageLink, projectLink } from "./place.ts";
import { AboutFields, MemberFields, PageProblem } from "./ProjectFields.tsx";

const PARTS = ["general", "places", "state"] as const;

type Props = {
  project: Project;
  /** The open one, as the address has it */
  part?: string;
  experts: Expert[];
  models: ModelOption[];
  onChange: () => Promise<void>;
};

/** What the user has said about a project. Every change is saved at once. */
export function ProjectSettings({ project, part: wanted, experts, models, onChange }: Props) {
  const texts = useTexts().project;
  const [problem, setProblem] = useState<Problem | null>(null);
  /** What the user has changed, until the project comes back with it */
  const [unsaved, setUnsaved] = useState<Partial<ProjectDraft>>({});
  /** Changes are saved one after the other, so that the last one counts. */
  const saving = useRef(Promise.resolve(true));
  const part = PARTS.find((each) => each === wanted) ?? PARTS[0];
  const draft = { ...project, ...unsaved };
  const nav = useRef<HTMLElement>(null);

  // On a narrow screen the parts stand in one row, which can be longer than the screen.
  useEffect(() => {
    const row = nav.current!;
    const open = row.querySelector<HTMLElement>("[aria-current]")!;
    row.scrollLeft = open.offsetLeft - row.offsetLeft - (row.clientWidth - open.offsetWidth) / 2;
  }, [part]);

  /** Returns whether it worked. */
  async function run(work: () => Promise<void>): Promise<boolean> {
    setProblem(null);
    try {
      await work();
      await onChange();
      return true;
    } catch (error) {
      setProblem(toProblem(error));
      return false;
    }
  }

  async function change(part: Partial<ProjectDraft>): Promise<boolean> {
    setUnsaved((now) => ({ ...now, ...part }));
    saving.current = saving.current.then(() => run(() => changeProject(project.id, part)));
    const worked = await saving.current;
    setUnsaved((now) => {
      const others = Object.entries(now).filter(([key, value]) => {
        return value !== part[key as keyof ProjectDraft];
      });
      return Object.fromEntries(others);
    });
    return worked;
  }

  function renderPart() {
    if (part === "state") return <StatePart project={project} run={run} />;
    if (project.problem) return <PageProblem problem={project.problem} />;
    if (part === "places") {
      return (
        <>
          <section>
            <h2>{texts.repositories}</h2>
            <p className="small dim">{texts.repositoriesHint}</p>
            <EntryList
              entries={draft.repositories}
              label={texts.repositoryAddress}
              placeholder="https://github.com/my-team/my-repository"
              removeLabel={texts.removeRepository}
              onChange={(repositories) => change({ repositories })}
            />
          </section>
          <section>
            <h2>{texts.given}</h2>
            <p className="small dim">{texts.givenHint}</p>
            <EntryList
              entries={draft.folders}
              label={texts.givenPlaceholder}
              removeLabel={texts.removeGiven}
              onChange={(folders) => change({ folders })}
            />
          </section>
        </>
      );
    }
    return (
      <>
        <AboutFields draft={draft} onChange={change} />
        <section>
          <h2>{texts.model}</h2>
          <ModelRow
            {...texts.managerModel}
            models={models}
            model={draft.managerModel}
            effort={draft.managerEffort}
            onModel={(managerModel) => void change({ managerModel })}
            onEffort={(managerEffort) => void change({ managerEffort })}
          />
          <ModelRow
            {...texts.requestModel}
            models={models}
            model={draft.model}
            effort={draft.effort}
            onModel={(model) => void change({ model })}
            onEffort={(effort) => void change({ effort })}
          />
        </section>
        <MemberFields chosen={draft.experts} experts={experts} onChange={change} />
      </>
    );
  }

  return (
    <main>
      <div className="column wide settings-page parts">
        <nav ref={nav} aria-label={texts.settingsParts}>
          {PARTS.map((each) => (
            <a
              key={each}
              href={projectLink(project.id, "settings", each)}
              aria-current={each === part ? "page" : undefined}
            >
              {texts.parts[each]}
            </a>
          ))}
        </nav>
        <div className="settings">
          {problem && <PageProblem problem={problem} />}
          {renderPart()}
        </div>
      </div>
    </main>
  );
}

type RowProps = { name: string; hint: string; children: ReactNode };

/** What it is, and beside it what the user can do about it */
function Row({ name, hint, children }: RowProps) {
  return (
    <div className="row">
      <div>
        <b>{name}</b>
        <small>{hint}</small>
      </div>
      {children}
    </div>
  );
}

type ModelRowProps = {
  models: ModelOption[];
  /** Names of the two fields for people who can't see the row */
  modelLabel: string;
  effortLabel: string;
  model: ProjectDraft["model"];
  effort: ProjectDraft["effort"];
  onModel: (model: ProjectDraft["model"]) => void;
  onEffort: (effort: ProjectDraft["effort"]) => void;
} & Omit<RowProps, "children">;

function ModelRow(props: ModelRowProps) {
  const { models, name, hint, modelLabel, effortLabel, model, effort, onModel, onEffort } = props;
  const { usualEffort } = useTexts().expert;
  return (
    <Row name={name} hint={hint}>
      <div className="pick">
        <ModelPicker
          options={models}
          value={model ?? ""}
          noneLabel={usualEffort}
          label={modelLabel}
          onChange={(id) => onModel(id || null)}
        />
        <EffortPicker
          offered={offeredEfforts(models, model)}
          value={effort}
          noneLabel={usualEffort}
          name={effortLabel}
          onChange={onEffort}
        />
      </div>
    </Row>
  );
}

type StateProps = { project: Project; run: (work: () => Promise<void>) => Promise<boolean> };

function StatePart({ project: { id, state, directory }, run }: StateProps) {
  const { project: texts, chats: chatTexts } = useTexts();
  const [deleting, setDeleting] = useState(false);

  const setState = (state: ProjectState) =>
    void run(async () => {
      await setProjectState(id, state);
      if (state === "archived") location.hash = pageLink("archive");
    });

  const remove = () =>
    void run(async () => {
      await deleteProject(id);
      location.hash = homeLink;
    });

  return (
    <>
      <section>
        {state !== "archived" && (
          <Row name={texts.pause} hint={texts.pauseHint}>
            {state === "active" ? (
              <button type="button" onClick={() => setState("paused")}>
                {texts.pause}
              </button>
            ) : (
              <button type="button" className="main" onClick={() => setState("active")}>
                {texts.resume}
              </button>
            )}
          </Row>
        )}
        <Row name={texts.archive} hint={texts.archiveHint}>
          {state === "archived" ? (
            <button type="button" className="main" onClick={() => setState("active")}>
              {texts.restore}
            </button>
          ) : (
            <button type="button" onClick={() => setState("archived")}>
              {texts.archive}
            </button>
          )}
        </Row>
        <Row name={texts.remove} hint={texts.removeHint}>
          {deleting ? (
            <div className="pick">
              <button type="button" className="alert" onClick={remove}>
                {texts.confirmRemove}
              </button>
              <button type="button" onClick={() => setDeleting(false)}>
                {chatTexts.cancel}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setDeleting(true)}>
              {texts.delete}
            </button>
          )}
        </Row>
      </section>
      <section>
        <h2>{texts.folder}</h2>
        <p className="small dim">{texts.folderHint}</p>
        <p className="path">{directory}</p>
      </section>
    </>
  );
}
