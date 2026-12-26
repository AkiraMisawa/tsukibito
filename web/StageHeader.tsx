import type { Expert, ExpertRequest } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import type { Person } from "./people.ts";
import { Tabs, type Tab } from "./Tabs.tsx";

type Props = {
  person: Person;
  /** One line below the name */
  detail: string;
  problem?: Expert["problem"];
  state?: ExpertRequest["state"];
  tabs: Tab[];
};

/** Who has the stage, and the views on them */
export function StageHeader({ person: { name, shape }, detail, problem, state, tabs }: Props) {
  const texts = useTexts();

  return (
    <>
      <Face shape={shape} state={state} />
      <div className="who">
        <h1>{name}</h1>
        <p className={problem ? "alert" : "dim"}>{problem ? explain(texts, problem) : detail}</p>
      </div>
      <Tabs label={texts.tabs.label} tabs={tabs} />
    </>
  );
}
