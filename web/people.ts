import { createContext, useContext } from "react";
import type { ChatSummary, Expert, ExpertRequest } from "../shared/chat.ts";
import type { FileVersion, Project } from "../shared/projects.ts";
import type { Shape } from "./Face.tsx";
import type { Writer } from "./parts.ts";

/** The id of the review agent. No expert can have it, because theirs name folders */
export const REVIEWER = "@reviewer";

/** An expert or the review agent, or tsukibito if `id` is null */
export type Person = { id: string | null; name: string; shape?: Shape };

/** Finds an expert or the review agent by its id, and tsukibito without one. */
export type People = (id?: string | null) => Person;

export const PeopleContext = createContext<People>(() => ({ id: null, name: "" }));

export function usePeople(): People {
  return useContext(PeopleContext);
}

/** The id of who works on a request */
export function workerOn(request: ExpertRequest | undefined): string | null {
  return request?.review ? REVIEWER : (request?.expert ?? null);
}

/** The expert who has written a file last. null if no expert has */
export function writerOf(versions: FileVersion[], chats: ChatSummary[], people: People): Writer | null {
  const [writer] = versions.flatMap(({ chatId }) => chats.find(({ id }) => id === chatId) ?? []);
  // Whoever is in charge of a thread gets what is about a part of it.
  const thread = chats.find(({ id }) => id === writer?.request?.helps) ?? writer;
  return thread?.request ? { name: people(workerOn(thread.request)).name, request: thread.id } : null;
}

/** Whoever is in charge of a request, and then everybody who helps with it, once each */
export function crewOf(request: ExpertRequest, people: People): Person[] {
  const lead = people(workerOn(request));
  const helpers = new Set(request.parts?.map(({ expert }) => expert));
  return [lead, ...[...helpers].filter((id) => id !== lead.id).map(people)];
}

/** The experts that can be asked in a project */
export function expertsIn(project: Project, experts: Expert[]): Expert[] {
  return experts.filter(
    ({ id, problem }) => !problem && (project.experts.length === 0 || project.experts.includes(id)),
  );
}

export function meet(experts: Expert[], manager: string, reviewer: string): People {
  const known = new Map(experts.map((expert) => [expert.id, expert]));
  return (id) => {
    if (!id) return { id: null, name: manager };
    if (id === REVIEWER) return { id, name: reviewer, shape: "reviewer" };
    // An expert that is gone still has its requests.
    const { name = id, face = 0 } = known.get(id) ?? {};
    return { id, name, shape: face };
  };
}
