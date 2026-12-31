import type { ShownThing } from "../shared/shown.ts";
import { formatMoment } from "./dates.ts";
import { FilePicture } from "./FilePicture.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";

/** Kinds of things that aren't files. Notes are */
const PICTURES = {
  request: "M8 10h32v24H22l-8 8v-8H8zM15 19h18M15 26h11",
  talk: "M8 10h32v24H22l-8 8v-8H8zM15 19h18M15 26h11",
  task: "M8 10h32v34H8zM15 27l6 6 12-13",
  page: "M6 10h36v34H6zM6 18h36M18 18v26",
};

type Props = {
  thing: ShownThing;
  name: string;
  isOpen: boolean;
  onOpen: () => void;
};

/** Something of the app that tsukibito has shown. A click opens it beside the conversation. */
export function ShownCard({ thing: { link, kind, by, at }, name, isOpen, onOpen }: Props) {
  const { shown: texts } = useTexts();
  const language = useLanguage();
  const people = usePeople();
  const about = [
    kind === "page" ? texts.hint : texts.kinds[kind],
    by !== undefined && people(by).name,
    at !== undefined && formatMoment(at, language),
  ];
  return (
    <a
      className="file-card"
      href={link}
      aria-current={isOpen || undefined}
      onClick={(event) => {
        // In a pane, it opens there instead of beside this conversation.
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpen();
      }}
    >
      {kind === "file" || kind === "note" ? (
        <FilePicture name={link} />
      ) : (
        <svg className="file-picture" viewBox="0 0 48 54" aria-hidden="true">
          <path d={PICTURES[kind]} />
        </svg>
      )}
      <span>
        <b>{name}</b>
        <small>{isOpen ? texts.isOpen : about.filter(Boolean).join(" · ")}</small>
      </span>
    </a>
  );
}
