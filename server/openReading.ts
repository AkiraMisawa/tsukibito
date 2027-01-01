import { relative } from "node:path";
import { readGivenPlace, readNotePlace, readPlace } from "../shared/places.ts";
import { OUTSIDE } from "../shared/projects.ts";
import type { Agent } from "./agent.ts";
import type { ToolCall, ToolOutput } from "./engine.ts";
import { readNote } from "./notes.ts";
import { cutText, readProjectFile } from "./projectTools.ts";

type Options = {
  /** The project of the conversation, whose files are the only ones that it can read */
  project?: string;
  page?: number;
};

/**
 * Reads for tsukibito what stands beside the conversation, by its address in the app. null if that is a
 * conversation, which has another way to be read.
 */
export async function readOpen(
  agent: Agent,
  address: string,
  { project, page }: Options,
  call: ToolCall,
): Promise<ToolOutput | null> {
  const place = readPlace(address);
  const readNoteOf = async (expert: string, file: string) => {
    const text = await readNote(agent.experts, expert, file);
    agent.noteUse(call.chatId, expert, relative("knowledge", file));
    return cutText(text);
  };
  if (place.kind === "chat") return null;
  if (place.kind === "tasks" && place.task) return agent.desk.read(place.task);
  if (place.kind === "expert" && place.tab === "knowledge" && place.file) {
    return readNoteOf(place.id, place.file);
  }
  if (place.kind === "results" && place.file) {
    if (project !== undefined) throw new Error("It belongs to no project, so nobody can read it in one");
    return readProjectFile(agent, OUTSIDE, place.file, { page }, call);
  }
  if (place.kind === "project" && place.file) {
    if (project !== undefined && place.id !== project) throw new Error("It belongs to another project");
    if (place.view === "knowledge") {
      const { expert, file } = readNotePlace(place.file);
      return readNoteOf(expert, file);
    }
    if (place.view === "files" && readGivenPlace(place.file) === null) {
      return readProjectFile(agent, place.id, place.file, { page }, call);
    }
  }
  throw new Error("Only an expert, or list_more of operate_app, can read this. Or go by what is selected in it");
}
