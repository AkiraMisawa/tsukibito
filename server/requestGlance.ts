import type { ChatSummary } from "../shared/chat.ts";
import { isOpen } from "../shared/chatState.ts";
import { localDay } from "../shared/days.ts";
import { oneLine, shortened } from "../shared/plainText.ts";
import { shortId } from "../shared/requestId.ts";
import type { Project } from "../shared/projects.ts";
import { currentStep } from "../shared/steps.ts";
import { toRepository } from "./repositoryAddress.ts";

/** What tsukibito gets without having asked. find_requests has the others */
const MAX_GLANCED = 12;
const MAX_LENGTH = { title: 60, standing: 100, goal: 100 };

/** The projects that tsukibito can have work done in, for a conversation outside of them */
export function glanceAtProjects(projects: Project[]): string[] {
  if (projects.length === 0) return [];
  const lines = projects.slice(0, MAX_GLANCED).map(({ id, name, goal, experts, repositories }) => {
    const code = repositories.map((address) => toRepository(address, "/").name);
    return [id, oneLine(name), shortened(oneLine(goal), MAX_LENGTH.goal), experts.join(", ") || "all", code.join(", ")].join(" | ");
  });
  const more = projects.length > lines.length ? `, ${lines.length} of ${projects.length}` : "";
  return [`Projects by now${more}: id | name | goal | experts | repositories`, ...lines];
}

/**
 * The requests that tsukibito can go on with, for a conversation that begins: those of its project,
 * or all of them outside of any. `chats` are newest first. What began by itself every day would hide
 * the others once it has ended.
 */
export function glanceAtRequests(chats: ChatSummary[], project: string | undefined, projects: Project[]): string[] {
  const known = chats.filter(({ request, ...chat }) => {
    if (!request || request.helps || request.review || (project !== undefined && chat.project !== project)) return false;
    return isOpen({ request, ...chat }) || !(request.trigger || request.tidied);
  });
  const listed = known.toSorted((a, b) => Number(isOpen(b)) - Number(isOpen(a))).slice(0, MAX_GLANCED);
  if (listed.length === 0) return [];
  const more = known.length > listed.length ? `, ${listed.length} of ${known.length}` : "";
  return [`Requests by now${more}: id | title | expert | state`, ...listed.map((chat) => describe(chat, project ? [] : projects))];
}

function describe({ id, title, updatedAt, request, ...chat }: ChatSummary, projects: Project[]): string {
  const { expert, state, steps, conclusion } = request!;
  const day = localDay(new Date(updatedAt));
  const standing = state === "done" ? [`done ${day}`, conclusion] : [state, steps && currentStep(steps).name];
  const place = projects.find(({ id }) => id === chat.project)?.name;
  const who = `${expert ?? "you"}${place ? ` in ${oneLine(place)}` : ""}`;
  const cells = [shortId(id), shortened(oneLine(title), MAX_LENGTH.title), who];
  return [...cells, shortened(oneLine(standing.filter(Boolean).join(": ")), MAX_LENGTH.standing)].join(" | ");
}
