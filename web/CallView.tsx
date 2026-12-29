import type { ReactNode } from "react";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import type { Person } from "./people.ts";

type Props = {
  /** Who was asked */
  person: Person;
  /** The part of the work, with a link to it */
  title: ReactNode;
  /** What they were asked to do */
  order?: string;
  /** The answer, or how it stands */
  children: ReactNode;
};

/** Whoever is in charge of a thread has asked someone else: what for, and what came of it */
export function CallView({ person: { name, shape }, title, order, children }: Props) {
  const texts = useTexts().chats;
  return (
    <details className="call" open>
      <summary>
        <Face shape={shape} />
        <span>
          {texts.asked(name)} {title}
        </span>
      </summary>
      {order && <p className="order dim">{order}</p>}
      {children}
    </details>
  );
}
