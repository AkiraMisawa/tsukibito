import { useEffect, useState } from "react";
import { nameOf, type ProjectFile, type SavedFile } from "../shared/projects.ts";
import { useOrigin } from "./fileTexts.ts";
import { useTexts } from "./language.ts";
import { projectLink } from "./place.ts";

type Props = {
  project: string;
  file: ProjectFile;
  /** The one that was saved where the card stands. Without it, the card tells who wrote the newest */
  version?: number;
};

/** A result of a project. A click opens it beside the conversation. */
export function FileCard({ project, file: known, version }: Props) {
  const { file, title } = known;
  const texts = useTexts().project;
  const origin = useOrigin();
  const name = nameOf(file);
  const about = [
    name !== title && name,
    texts.version(version ?? known.version),
    version === undefined && origin(known),
    version !== undefined && version < known.version && texts.newest(known.version),
  ];
  return (
    <a className="file-card" href={projectLink(project, "files", file)}>
      <svg viewBox="0 0 48 54" aria-hidden="true">
        <path d={pictureOf(file)} />
      </svg>
      <span>
        <b>{title}</b>
        <small>{about.filter(Boolean).join(" · ")}</small>
      </span>
    </a>
  );
}

type SavedProps = {
  project: string;
  saved: SavedFile;
  /** What the project keeps. Not set until it is loaded */
  files: ProjectFile[] | undefined;
  /** Loads the list again. */
  onMissing: () => Promise<void>;
};

/** The card of a result where it was saved */
export function SavedCard({ project, saved, files, onMissing }: SavedProps) {
  const known = files?.find(({ file }) => file === saved.file);
  // Something else can have the name of a file that was deleted.
  const isMissing = files !== undefined && (!known || known.version < saved.version);
  /** Whether the list that lacks it is newer than the file */
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!isMissing) return;
    let current = true;
    onMissing().then(
      () => current && setGone(true),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [isMissing, onMissing]);

  if (known && !isMissing) return <FileCard project={project} file={known} version={saved.version} />;
  return gone ? <GoneFile file={saved.file} /> : null;
}

/** Stands where a result was saved that nobody can open any more */
export function GoneFile({ file }: { file: string }) {
  return <p className="dim small">{useTexts().project.gone(nameOf(file))}</p>;
}

function pictureOf(file: string): string {
  if (/\.md$/i.test(file)) return "M8 9h22M8 15h30M8 20h26M8 41h30M8 46h18M8 35l7-5 6 3 8-7 9 4";
  if (/\.[ct]sv$/i.test(file)) return "M6 10h36v34H6zM6 18h36M6 26h36M6 35h36M18 10v34M30 10v34";
  if (/\.html?$/i.test(file)) return "M5 10h38v34H5zM5 18h38M9 14h1M14 14h1M12 25h13v12H12zM30 25h8M30 31h8M30 37h5";
  return "M11 6h18l9 9v33H11zM29 6v9h9";
}
