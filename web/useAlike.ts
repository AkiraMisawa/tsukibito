import { useEffect, useState } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { isDiagram, readDiagram } from "../shared/diagram.ts";
import type { ProjectFile } from "../shared/projects.ts";
import { fetchFileVersions, fetchProjectFile } from "./api.ts";
import { isIn, type Part } from "./parts.ts";
import { usePeople, writerOf } from "./people.ts";

const NONE: Part[] = [];

/** The parts of other diagrams that are called like one that the message is about, and aren't in it yet */
export function useAlike(project: string | undefined, files: ProjectFile[] = [], chats: ChatSummary[], added: Part[]): Part[] {
  const people = usePeople();
  /** The parts of all diagrams of the project, once somebody has pointed at one of them */
  const [known, setKnown] = useState(NONE);
  const isAsked = added.some(({ file, name }) => name !== undefined && isDiagram(file.path));
  const diagrams = isAsked ? files.filter(({ file }) => isDiagram(file)) : [];

  useEffect(() => {
    if (!project || diagrams.length < 2) return;
    let isCurrent = true;
    const read = async ({ file, title }: ProjectFile) => {
      const [{ text }, versions] = await Promise.all([fetchProjectFile(project, file), fetchFileVersions(project, file)]);
      const lines = (text ?? "").split(/\r?\n/);
      const writer = writerOf(versions, chats, people);
      const parts = readDiagram(text ?? "").diagram.stages.flatMap(({ parts }) => parts);
      return parts.map(({ name, line }): Part => ({ file: { path: file, title }, text: lines[line - 1]!.trim(), name, writer }));
    };
    Promise.all(diagrams.map(read)).then(
      (parts) => isCurrent && setKnown(parts.flat()),
      // It is only an offer.
      () => {},
    );
    return () => {
      isCurrent = false;
    };
  }, [project, diagrams.map(({ file, updatedAt }) => `${file} ${updatedAt}`).join()]);

  if (diagrams.length < 2) return NONE;
  const names = new Set(known.flatMap((part) => (added.some(({ file, text }) => file.path === part.file.path && text === part.text) ? part.name : [])));
  return known.filter((part) => names.has(part.name) && !isIn(added, part));
}
