import { useReducer } from "react";
import { isIn, type Part, type Writer } from "./parts.ts";
import type { Said } from "./replies.ts";

/** What the next message is about */
export type About = {
  /** What it replies to */
  said: Said | null;
  parts: Part[];
  /** Whether it goes straight to the expert who has said or written that, and not to tsukibito */
  direct: boolean;
};

const NOTHING: About = { said: null, parts: [], direct: true };

/** By the place where the message is written, like its text. It lasts as long as the page. */
const kept = new Map<string, About>();

/** What a message is about stays with it while the user looks at something else. */
export function useAbout(place: string) {
  const [, render] = useReducer((count: number) => count + 1, 0);
  // What has changed since the last render counts, too.
  const read = () => kept.get(place) ?? NOTHING;

  function change(changes: Partial<About>) {
    kept.set(place, { ...read(), ...changes });
    render();
  }

  return {
    about: read(),
    change,
    add(part: Part) {
      const { parts } = read();
      if (!isIn(parts, part)) change({ parts: [...parts, part] });
    },
    /** The user begins with who gets it again, once there is nothing left to be about. */
    takeOut(part: Part) {
      const { said, parts, direct } = read();
      const others = parts.filter((other) => other !== part);
      change({ parts: others, direct: direct || (!said && others.length === 0) });
    },
    /** Keeps only what was added after this was sent. */
    drop(sent: About) {
      const { said, parts, direct } = read();
      change({
        said: said === sent.said ? null : said,
        parts: parts.filter((part) => !sent.parts.includes(part)),
        direct: read() === sent || direct,
      });
    },
  };
}

/** The expert who could get the message straight. null if that would be nobody, or more than one */
export function receiverOf({ said, parts }: About): Writer | null {
  if (said) return said.request ? { name: said.name, request: said.request } : null;
  const [first, ...others] = parts.map(({ writer }) => writer);
  return first && others.every((writer) => writer?.request === first.request) ? first : null;
}
