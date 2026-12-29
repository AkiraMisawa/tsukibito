import { isIn, type Part, type Writer } from "./parts.ts";
import type { Said } from "./replies.ts";
import { useUnfinished } from "./unfinished.ts";

/** What the next message is about */
export type About = {
  /** What it replies to */
  said: Said | null;
  parts: Part[];
  /** Whether it goes straight to the expert who has said or written that, and not to tsukibito */
  direct: boolean;
};

const NOTHING: About = { said: null, parts: [], direct: true };

/** What a message is about stays with it, by the place where the user writes it. */
export function useAbout(place: string) {
  const { value: about, set } = useUnfinished(`${place} about`, NOTHING, { lasting: true });

  return {
    about,
    change: (changes: Partial<About>) => set((now) => ({ ...now, ...changes })),
    add(part: Part) {
      set((now) => (isIn(now.parts, part) ? now : { ...now, parts: [...now.parts, part] }));
    },
    /** The user begins with who gets it again, once there is nothing left to be about. */
    takeOut(part: Part) {
      set(({ said, parts, direct }) => {
        const others = parts.filter((other) => other !== part);
        return { said, parts: others, direct: direct || (!said && others.length === 0) };
      });
    },
    /** Keeps only what was added after this was sent. */
    drop(sent: About) {
      set((now) => ({
        said: now.said === sent.said ? null : now.said,
        parts: now.parts.filter((part) => !sent.parts.includes(part)),
        direct: now === sent || now.direct,
      }));
    },
  };
}

/** The expert who could get the message straight. null if that would be nobody, or more than one */
export function receiverOf({ said, parts }: About): Writer | null {
  if (said) return said.request ? { name: said.name, request: said.request } : null;
  const [first, ...others] = parts.map(({ writer }) => writer);
  return first && others.every((writer) => writer?.request === first.request) ? first : null;
}
