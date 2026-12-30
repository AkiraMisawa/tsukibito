import type { ChatSummary } from "../shared/chat.ts";
import { needsUser } from "../shared/chatState.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import { ask } from "./approvalTexts.ts";
import { approvalsOf, describePullRequest, describeReview, firstQuestion, needsLook } from "./requests.ts";
import type { Overview } from "./useOverview.ts";

/** What there is to tell about a conversation. Whatever differs from before is new. */
export type News = {
  /** The id of its first question */
  question?: string;
  /** What it says now that nothing is in progress any more */
  end?: string;
};

export function newsOf({ request, questions, inquiry, wentOn }: ChatSummary): News {
  // Whoever is in charge of a thread tells what comes of its parts.
  if (request?.helps) return {};
  const question = ((request ? approvalsOf(request) : questions)?.[0] ?? inquiry)?.id;
  if (!request) return { question, end: wentOn?.at };
  if (question || request.state === "working" || request.state === "queued") return { question };
  const needy = request.pullRequests.filter(needsLook);
  return { end: needy.length > 0 ? JSON.stringify(needy) : "ended" };
}

/** Whether the user wants to hear of a conversation. Without a project, always */
export function wantsNews(chat: ChatSummary, project: Project | undefined): boolean {
  if (!project) return true;
  const { notify, notifyManager, notifyRequests } = project;
  if (!notify) return false;
  if (!chat.request) return notifyManager;
  return notifyRequests === "all" || (notifyRequests === "needed" && needsUser(chat));
}

/** In one line. The conversation has news. */
export function describeNews(chat: ChatSummary, texts: Texts): string {
  const { request, questions, wentOn } = chat;
  const decision = firstQuestion(chat, texts);
  if (!request) {
    const question = questions?.[0] ? ask(questions[0], texts) : decision;
    if (question) return `${texts.states.waiting} · ${question}`;
    return wentOn?.problem ? explain(texts, wentOn.problem) : texts.notifications.wentOn;
  }
  const { state, problem, pullRequests, conclusion } = request;
  const needy = pullRequests.find(needsLook);
  const news = needy ? describePullRequest(needy, texts) : describeReview(request, texts);
  const detail = problem ? explain(texts, problem) : (decision ?? news ?? conclusion);
  return [texts.states[state], detail].filter(Boolean).join(" · ");
}

/** How much the app proposes by itself */
export const countProposals = ({ improvements, checkups }: Overview): number => improvements.length + checkups.length;

/** What tsukibito has for the user, in one line */
export function describeManager(overview: Overview, { sidebar: texts }: Texts): string {
  const { chats, current } = overview;
  const waiting = current.filter(needsUser).length;
  if (waiting > 0) return texts.waiting(waiting);
  // A proposal comes before the first message of a day. It doesn't push away what was said since.
  const hasBegun = chats.some(({ part }) => part?.isCurrent);
  return countProposals(overview) > 0 && !hasBegun ? texts.proposes : texts.nothingWaiting;
}
