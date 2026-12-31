import { useLayoutEffect, useRef, useState } from "react";
import type { PageNews } from "../shared/pages.ts";
import type { ReadCells } from "./copying.ts";
import { useTexts } from "./language.ts";
import { useSelect } from "./pointing.ts";

const MAX_PROBLEMS = 3;
const MAX_PROBLEM_LENGTH = 200;

type Props = {
  address: string;
  title: string;
  /** Gets what reads the words that the user has marked, or null if there are none. */
  onSelect: (read: ReadCells) => void;
};

/** A web page that an expert has written. It runs in a frame from which it reaches nothing */
export function PageView({ address, title, onSelect: own }: Props) {
  const onSelect = useSelect(own)!;
  const texts = useTexts().project.page;
  const frame = useRef<HTMLIFrameElement>(null);
  const [problems, setProblems] = useState<string[]>([]);

  // Before the page can say something
  useLayoutEffect(() => {
    const listen = ({ source, data }: MessageEvent) => {
      if (source !== frame.current!.contentWindow) return;
      const { kind, text } = Object(data) as Partial<PageNews>;
      if (typeof text !== "string") return;
      if (kind === "marked") {
        const words = text.trim();
        return onSelect(words ? () => ({ text: words, name: words }) : null);
      }
      if (kind !== "error" && kind !== "blocked") return;
      const problem = texts[kind](text.slice(0, MAX_PROBLEM_LENGTH));
      setProblems((all) => (all.includes(problem) ? all : [...all, problem].slice(0, MAX_PROBLEMS)));
    };
    addEventListener("message", listen);
    return () => {
      removeEventListener("message", listen);
      onSelect(null);
    };
  }, []);

  return (
    <>
      <iframe ref={frame} src={address} title={title} sandbox="allow-scripts allow-forms" />
      {/* Above it, they would move the page between two clicks, or within one. */}
      {problems.map((problem) => (
        <p key={problem} className="notice">
          {problem}
        </p>
      ))}
    </>
  );
}
