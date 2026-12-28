import { useEffect, useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import type { ProjectDraft } from "../shared/projects.ts";
import { createProject, moveChat, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";
import { chatLink, homeLink, projectLink } from "./place.ts";
import { EMPTY, keepTyped, readTyped, type Typed } from "./projectDraft.ts";
import { AboutFields, MemberFields, PageProblem } from "./ProjectFields.tsx";
import { asText, TextControl } from "./TextControl.tsx";

const NOTHING: ProjectDraft = {
  name: "",
  goal: "",
  instructions: "",
  experts: [],
  repositories: [],
  folders: [],
  model: null,
  effort: null,
  managerModel: null,
  managerEffort: null,
  notify: true,
  notifyManager: true,
  notifyRequests: "all",
  resumeAfterLimit: true,
};

/** Longer than this, a title is a question rather than a name. */
const MAX_NAME = 60;
const nameFrom = (title = "") => (title.length <= MAX_NAME ? title : "");

type Props = {
  experts: Expert[];
  /** The conversation that moves into the project */
  from?: ChatSummary;
  /** Its id, which is known before the conversation is */
  fromId?: string;
  onChange: () => Promise<void>;
};

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** The page to create a project. What is missing here can follow in its settings. */
export function NewProject({ from, fromId, experts, onChange }: Props) {
  const texts = useTexts().project;
  // What the user typed here before stays until the project is created or the user cancels.
  const [before] = useState<Typed>(() => readTyped(fromId) ?? { ...EMPTY, name: nameFrom(from?.title) });
  const [typed, setTyped] = useState(before);
  const [problem, setProblem] = useState<Problem | null>(null);
  const done = useRef(false);
  const change = async (part: Partial<Typed>) => setTyped((typed) => ({ ...typed, ...part }));

  // Every change is kept as it happens, because a field that isn't left yet is lost with a reload.
  useEffect(() => {
    if (typed !== before && !done.current) keepTyped(fromId, typed);
  }, [typed, before, fromId]);

  async function create() {
    setProblem(null);
    try {
      const expert = from?.request?.expert;
      const chosen = typed.experts;
      // Whoever works on the conversation works on the project, too.
      const experts = [...new Set([...chosen, ...(expert ? [expert] : [])])];
      const id = await createProject({
        ...NOTHING,
        name: typed.name.trim(),
        goal: typed.goal.trim(),
        instructions: typed.instructions.trim(),
        repositories: lines(typed.repositories),
        experts: chosen.length > 0 ? experts : [],
      });
      // From here on it is a project, not a draft.
      done.current = true;
      keepTyped(fromId, null);
      if (from) await moveChat(from.id, id);
      await onChange();
      location.hash = from ? chatLink(from.id) : projectLink(id);
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  function cancel() {
    done.current = true;
    keepTyped(fromId, null);
    location.hash = fromId ? chatLink(fromId) : homeLink;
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
          <AboutFields
            draft={typed}
            onChange={change}
            onType={(key, text) => void change({ [key]: text })}
          />
          <MemberFields chosen={typed.experts} experts={experts} onChange={change} />
          <section>
            <h2>{texts.repositories}</h2>
            <p className="small dim">
              {texts.repositoriesHint} {texts.onePerLine}
            </p>
            <TextControl
              label={texts.repositories}
              value={typed.repositories}
              format={asText}
              multiline
              onChange={(text) => change({ repositories: (text as string) ?? "" })}
              onType={(text) => void change({ repositories: text })}
            />
          </section>
          <section>
            {problem && <PageProblem problem={problem} />}
            <div className="choices">
              <button type="submit" className="main">
                {texts.create}
              </button>
              <button type="button" onClick={cancel}>
                {texts.cancel}
              </button>
            </div>
          </section>
        </form>
      </div>
    </main>
  );
}
