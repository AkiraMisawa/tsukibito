import { useEffect, useRef } from "react";
import type { Expert, ExpertRequest } from "../shared/chat.ts";
import { explain } from "../shared/problems.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import type { Person } from "./people.ts";

export type Tab = { label: string; link: string; current: boolean };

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
  const nav = useRef<HTMLElement>(null);
  const current = tabs.find(({ current }) => current)?.link;

  // On narrow screens the tabs scroll sideways.
  useEffect(() => {
    const show = () =>
      nav.current
        ?.querySelector("[aria-current]")
        ?.scrollIntoView({ block: "nearest", inline: "center" });
    show();
    // They get wider once their font has loaded.
    void document.fonts.ready.then(show);
  }, [current]);

  return (
    <>
      <Face shape={shape} state={state} />
      <div className="who">
        <h1>{name}</h1>
        <p className={problem ? "alert" : "dim"}>{problem ? explain(texts, problem) : detail}</p>
      </div>
      <nav className="tabs" ref={nav} aria-label={texts.tabs.label}>
        {tabs.map(({ label, link, current }) => (
          <a key={label} href={link} aria-current={current ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
    </>
  );
}
