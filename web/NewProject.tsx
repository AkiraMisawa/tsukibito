import { useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import type { ProjectDraft } from "../shared/projects.ts";
import { createProject, moveChat, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";
import { chatLink, homeLink, projectLink } from "./place.ts";
import { AboutFields, MemberFields, PageProblem } from "./ProjectFields.tsx";
import { TextControl, type Format } from "./TextControl.tsx";
import { useProjectDraft } from "./useProjectDraft.ts";

/** Longer than this, a title is a question rather than a name. */
const MAX_NAME = 60;
const nameFrom = (title = "") => (title.length <= MAX_NAME ? title : "");

type Props = {
  experts: Expert[];
  /** The conversation that moves into the project */
  from?: ChatSummary;
  onChange: () => Promise<void>;
};

/** The page to create a project. What is missing here can follow in its settings. */
export function NewProject({ from, experts, onChange }: Props) {
  const { project: texts, chats } = useTexts();
  // What is typed stays while the user looks at another page.
  const { draft, change: keep, clear } = useProjectDraft(from?.id, nameFrom(from?.title));
  const [problem, setProblem] = useState<Problem | null>(null);
  const change = async (part: Partial<ProjectDraft>) => keep(part);

  function cancel() {
    location.hash = from ? chatLink(from.id) : homeLink;
    clear();
  }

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
      clear();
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
          {from && <p>{texts.from(from.title)}</p>}
          <AboutFields draft={draft} onChange={change} />
          <MemberFields chosen={draft.experts} experts={experts} onChange={change} />
          <section>
            <h2>{texts.repositories}</h2>
            <p className="small dim">
              {texts.repositoriesHint} {texts.onePerLine}
            </p>
            <TextControl
              label={texts.repositories}
              value={draft.repositories}
              format={asLines}
              multiline
              onChange={(lines) => change({ repositories: (lines as string[]) ?? [] })}
            />
          </section>
          <section>
            {problem && <PageProblem problem={problem} />}
            <div className="choices">
              <button type="submit" className="main">
                {texts.create}
              </button>
              <button type="button" onClick={cancel}>
                {chats.cancel}
              </button>
            </div>
          </section>
        </form>
      </div>
    </main>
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
