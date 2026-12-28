import type { Expert } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { ProjectDraft } from "../shared/projects.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { asText, TextControl } from "./TextControl.tsx";

type Change = (change: Partial<ProjectDraft>) => Promise<unknown>;
type AboutProps = {
  draft: ProjectDraft;
  onChange: Change;
  /** Hears the text of a field while it is typed */
  onType?: (change: Partial<ProjectDraft>) => void;
};

/** What a project is about */
export function AboutFields({ draft: { name, goal, instructions }, onChange, onType }: AboutProps) {
  const texts = useTexts().project;
  const save = (key: "name" | "goal" | "instructions") => async (value: unknown) => {
    await onChange({ [key]: (value as string) ?? "" });
  };
  const typing = (key: "name" | "goal" | "instructions") =>
    onType && ((text: string) => onType({ [key]: text }));
  return (
    <section>
      <label>
        <b>{texts.name}</b>
        <TextControl
          label={texts.name}
          value={name}
          format={asText}
          required
          placeholder={texts.namePlaceholder}
          onType={typing("name")}
          onChange={save("name")}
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
          onType={typing("goal")}
          onChange={save("goal")}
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
          onType={typing("instructions")}
          onChange={save("instructions")}
        />
      </label>
    </section>
  );
}

type MembersProps = { chosen: string[]; experts: Expert[]; onChange: Change };

/** Who works on a project */
export function MemberFields({ chosen, experts, onChange }: MembersProps) {
  const texts = useTexts().project;
  if (experts.length === 0) return null;

  /** Keeps experts that aren't there at the moment. */
  function choose(id: string, isChosen: boolean) {
    const others = chosen.filter((each) => each !== id);
    void onChange({ experts: isChosen ? [...others, id] : others });
  }

  return (
    <section>
      <h2>{texts.experts}</h2>
      <p className="small dim">{texts.expertsHint}</p>
      <ul className="members">
        {experts.map(({ id, name, description, face }) => (
          <li key={id}>
            <label>
              <input
                type="checkbox"
                checked={chosen.includes(id)}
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
  );
}

export function PageProblem({ problem }: { problem: Problem }) {
  return (
    <p className="notice error" role="alert">
      {explain(useTexts(), problem)}
    </p>
  );
}
