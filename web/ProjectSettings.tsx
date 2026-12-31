import { useEffect, useRef, useState } from "react";
import type { ChatSummary, Expert, ModelOption } from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import type { Problem } from "../shared/problems.ts";
import type { Project, ProjectDraft, ProjectState } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import {
  changeProject,
  deleteProject,
  restartProject,
  setProjectState,
  toProblem,
} from "./api.ts";
import { useGo } from "./beside.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { EntryList } from "./EntryList.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { MemoryPart } from "./MemoryPart.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { NotificationPart } from "./NotificationPart.tsx";
import { PageMain } from "./PageMain.tsx";
import { homeLink, pageLink, projectLink } from "./place.ts";
import { AboutFields, MemberFields, PageProblem } from "./ProjectFields.tsx";
import { Row, type RowProps } from "./Row.tsx";
import { Switch } from "./Switch.tsx";
import { forget } from "./unfinished.ts";
import { UsagePart } from "./UsagePart.tsx";
import { formatSpent, spent } from "./usageTable.ts";

const PARTS = ["general", "notifications", "memory", "places", "usage", "state"] as const;

type Props = {
  project: Project;
  /** The open one, as the address has it */
  part?: string;
  experts: Expert[];
  models: ModelOption[];
  /** The effort in the settings of the app */
  usualEffort: Effort | null;
  /** All conversations of the project */
  chats: ChatSummary[];
  /** What the project has used in this month */
  usage: PricedUsage[];
  onChange: () => Promise<void>;
};

/** What the user has said about a project. Every change is saved at once. */
export function ProjectSettings(props: Props) {
  const { project, part: wanted, experts, models, usualEffort, chats, usage, onChange } = props;
  const allTexts = useTexts();
  const texts = allTexts.project;
  const language = useLanguage();
  const [problem, setProblem] = useState<Problem | null>(null);
  /** What the user has changed, until the project comes back with it */
  const [unsaved, setUnsaved] = useState<Partial<ProjectDraft>>({});
  /** Changes are saved one after the other, so that the last one counts. */
  const saving = useRef(Promise.resolve(true));
  const part = PARTS.find((each) => each === wanted) ?? PARTS[0];
  const draft = { ...project, ...unsaved };
  const nav = useRef<HTMLElement>(null);
  // Where no expert fits, tsukibito also does requests, with the model for those.
  const talks = new Set(chats.filter(({ request }) => !request).map(({ id }) => id));
  const [talked, all] = [usage.filter(({ chatId }) => talks.has(chatId)), usage].map((records) =>
    formatSpent(spent(records), allTexts, language, "rough"),
  );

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
    if (part === "state") return <StatePart {...{ project, chats, run }} />;
    if (part === "usage") {
      const report = (error: unknown) => setProblem(toProblem(error));
      return <UsagePart project={project} chats={chats} experts={experts} onError={report} />;
    }
    if (project.problem) return <PageProblem problem={project.problem} />;
    if (part === "notifications") {
      return <NotificationPart project={draft} chats={chats} onChange={change} />;
    }
    if (part === "memory") {
      const report = (error: unknown) => setProblem(toProblem(error));
      return <MemoryPart {...{ project, models, usualEffort, chats, run }} onError={report} />;
    }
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
          {usage.length > 0 && (
            <p className="small dim">{allTexts.projectUsage.manager(talked!, all!)}</p>
          )}
          <ModelRow
            {...texts.requestModel}
            models={models}
            model={draft.model}
            effort={draft.effort}
            onModel={(model) => void change({ model })}
            onEffort={(effort) => void change({ effort })}
          />
          <Row {...texts.resumeAfterLimit}>
            <Switch
              label={texts.resumeAfterLimit.name}
              on={draft.resumeAfterLimit}
              onChange={(resumeAfterLimit) => void change({ resumeAfterLimit })}
            />
          </Row>
        </section>
        <MemberFields chosen={draft.experts} experts={experts} onChange={change} />
      </>
    );
  }

  return (
    <PageMain>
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
    </PageMain>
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

type StateProps = { project: Project; chats: ChatSummary[]; run: (work: () => Promise<void>) => Promise<boolean> };

function StatePart({ project: { id, state, directory }, chats, run }: StateProps) {
  const { project: texts, chats: chatTexts } = useTexts();
  const go = useGo();
  const [deleting, setDeleting] = useState(false);
  const [restart, setRestart] = useState<"none" | "running" | "done">("none");

  async function startAnew() {
    setRestart("running");
    setRestart((await run(() => restartProject(id))) ? "done" : "none");
  }

  const setState = (state: ProjectState) =>
    void run(async () => {
      await setProjectState(id, state);
      if (state === "archived") go(pageLink("archive"));
    });

  const remove = () =>
    void run(async () => {
      await deleteProject(id);
      for (const owner of [id, ...chats.map((chat) => chat.id)]) forget(owner);
      go(homeLink);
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
        {state === "active" && (
          <Row name={texts.restart} hint={texts.restartHint}>
            <button type="button" disabled={restart === "running"} onClick={() => void startAnew()}>
              {texts.restartNow}
            </button>
          </Row>
        )}
        {restart !== "none" && (
          <p className="small" role="status">
            {restart === "running" ? texts.restarting : texts.restarted}
          </p>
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
