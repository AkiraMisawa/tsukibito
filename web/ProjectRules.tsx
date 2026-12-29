import type { Project } from "../shared/projects.ts";
import { useTexts } from "./language.ts";
import { Rewriting } from "./Rewriting.tsx";
import { useUnfinished } from "./unfinished.ts";

type Props = {
  project: Project;
  /** Returns whether it worked. */
  onChange: (rules: string) => Promise<boolean>;
};

/** What everybody who works on a project has to keep to */
export function ProjectRules({ project: { id, instructions, problem }, onChange }: Props) {
  const { adding: texts, instructions: title, instructionsHint } = useTexts().project;
  /** What the rules were when the user began to change them. null while nobody does */
  const { value: former, set: begin, finish } = useUnfinished<string | null>(`${id} rules`, null);

  async function save(rules: string): Promise<boolean> {
    if (former !== instructions || !(await onChange(rules.trim()))) return false;
    finish();
    return true;
  }

  return (
    <section className="rules">
      <h2>
        {title}
        {former === null && !problem && (
          <button type="button" className="plain" onClick={() => begin(instructions)}>
            {texts.changeRules}
          </button>
        )}
      </h2>
      {former !== null ? (
        <Rewriting
          place={`${id} rules text`}
          label={title}
          text={former}
          isOutdated={former !== instructions}
          onSave={save}
          onCancel={finish}
        />
      ) : instructions ? (
        <p className="order">{instructions}</p>
      ) : (
        <p className="small dim">{instructionsHint}</p>
      )}
    </section>
  );
}
