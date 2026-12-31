import { useId, useState } from "react";
import type { Expert, ExpertFolder, ModelOption } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { taskModes, type TaskMode } from "../shared/tasks.ts";
import { toProblem } from "./api.ts";
import { EffortPicker, offeredEfforts } from "./EffortPicker.tsx";
import { ExpertUses } from "./ExpertUses.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { PageMain } from "./PageMain.tsx";
import { ShareExpert } from "./ShareExpert.tsx";
import { asText, TextControl } from "./TextControl.tsx";

type Props = {
  expert: Expert;
  models: ModelOption[];
  /** Whether it belongs into the personal repository of the user */
  isSaved: boolean;
  taskMode: TaskMode;
  /** Changes the user's own settings for this expert. Without a value, a setting is removed. */
  onChange: (path: string[], value: unknown) => Promise<void>;
  onTaskModeChange: (mode: TaskMode) => Promise<void>;
};

/** How an expert works for this user. What holds for everybody is changed in its file. */
export function ExpertSettings(props: Props) {
  const { expert, models, isSaved, taskMode, onChange, onTaskModeChange } = props;
  const texts = useTexts();
  const [failure, setFailure] = useState<Problem | null>(null);
  const { id, shared, description, usual, recommended, chosen, onlyHere, folders, uses, problem } = expert;

  async function run(change: Promise<void>) {
    setFailure(null);
    await change.catch((error) => setFailure(toProblem(error)));
  }
  const change = (path: string[], value: unknown) => run(onChange(path, value));

  return (
    <PageMain>
      <div className="column settings">
        {failure && <p className="notice error">{explain(texts, failure)}</p>}
        {problem ? (
          <p className="notice error">{texts.expert.problem(explain(texts, problem))}</p>
        ) : (
          <section>
            <label>
              {texts.composer.model}
              <ModelPicker
                options={models}
                value={chosen.model ?? ""}
                noneLabel={
                  recommended.model
                    ? texts.expert.recommended(recommended.model)
                    : texts.expert.sameModel
                }
                onChange={(model) => void change(["model"], model || undefined)}
              />
            </label>
            <EffortPicker
              offered={offeredEfforts(models, usual.model)}
              value={chosen.effort}
              noneLabel={
                recommended.effort
                  ? texts.expert.recommended(texts.effort.levels[recommended.effort])
                  : texts.expert.usualEffort
              }
              onChange={(effort) => void change(["effort"], effort ?? undefined)}
            />
            <small>{texts.expert.ownChoice}</small>
          </section>
        )}
        {!problem && (
          <section>
            <label>
              {texts.expert.tasks}
              <select
                value={taskMode}
                onChange={({ target }) => void run(onTaskModeChange(target.value as TaskMode))}
              >
                {taskModes.map((mode) => (
                  <option key={mode} value={mode}>
                    {texts.expert.taskModes[mode]}
                  </option>
                ))}
              </select>
            </label>
            <small>{texts.expert.tasksHint}</small>
          </section>
        )}
        {folders.length > 0 && (
          <section>
            <h2>{texts.expert.folders}</h2>
            <p>{texts.expert.foldersHint}</p>
            {folders.map((folder) => (
              <Folder
                key={folder.name}
                folder={folder}
                onChange={(path) => change(["folders", folder.name], path)}
              />
            ))}
          </section>
        )}
        {uses.length > 0 && (
          <ExpertUses
            key={`uses-${id}`}
            uses={uses}
            onError={(error) => setFailure(error ? toProblem(error) : null)}
          />
        )}
        {!problem && !onlyHere && (
          <ShareExpert
            key={id}
            id={id}
            shared={shared}
            onError={(error) => setFailure(error ? toProblem(error) : null)}
          />
        )}
        {isSaved && (
          <section>
            <div className="choice">
              <span>{texts.expert.onlyHere}</span>
              <button
                type="button"
                className="switch"
                role="switch"
                aria-label={texts.expert.onlyHere}
                aria-checked={onlyHere}
                onClick={() => void change(["onlyHere"], !onlyHere || undefined)}
              />
            </div>
            <small>{texts.expert.onlyHereHint}</small>
          </section>
        )}
        <section>
          {description && (
            <>
              <h2>{texts.expert.description}</h2>
              <p>{description}</p>
            </>
          )}
          <small>{texts.expert.descriptionHint(`${id}/EXPERT.md`)}</small>
        </section>
      </div>
    </PageMain>
  );
}

type FolderProps = { folder: ExpertFolder; onChange: (path: unknown) => Promise<void> };

function Folder({ folder: { name, path, suggestion }, onChange }: FolderProps) {
  const texts = useTexts().expert;
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="folder">
      <span>
        <code id={id}>{name}</code> {!path && <strong>{texts.folderMissing}</strong>}
      </span>
      <TextControl
        label={texts.folderPath(name)}
        value={path ?? undefined}
        format={asText}
        placeholder={texts.folderPlaceholder}
        onChange={onChange}
      />
      {!path && suggestion && (
        <button type="button" onClick={() => void onChange(suggestion)}>
          {texts.allowFolder(suggestion)}
        </button>
      )}
    </div>
  );
}
