import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { groupOf, threadsOf } from "../shared/chatState.ts";
import { addDays, localDay } from "../shared/days.ts";
import type { Task } from "../shared/tasks.ts";
import type { Trigger, TriggerRun } from "../shared/triggers.ts";
import { reasonsLeft, type Ending, type ReasonLeft, type Week, type WeekItem, type WeekRun, type WeekRuns } from "../shared/week.ts";

/** Automatic work, with the runs that could not start */
export type TriggerHistory = Pick<Trigger, "id" | "title" | "expert" | "project" | "when"> & { failed: TriggerRun[] };

type Known = {
  chats: ChatSummary[];
  /** Every task that there is, also those that are done */
  tasks: readonly Task[];
  triggers: TriggerHistory[];
  /** When a request was over */
  endingsOf: (request: string) => Ending[];
  /** Whether a project is out of the way, so that nothing in it is left to do */
  isPutAway: (project: string) => boolean;
  now: Date;
};

type Thread = ChatSummary & { request: ExpertRequest };

const dayOf = (iso: string) => localDay(new Date(iso));

/** Puts together what has ended in a week and what was left at its end, or is left now if it isn't over. */
export function lookBack(monday: string, { chats, tasks, triggers, endingsOf, isPutAway, now }: Known): Week {
  const today = localDay(now);
  const sunday = addDays(monday, 6);
  const isCurrent = today <= sunday;
  const isIn = (iso: string) => dayOf(iso) >= monday && dayOf(iso) <= sunday;

  const threads = threadsOf(chats);
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const ofTasks = new Set(tasks.flatMap(({ help }) => help?.request ?? []));

  /** When the request was over. Before the app kept that, only the time of the last message is known. */
  function allEndings({ id, updatedAt, request }: Thread): Ending[] {
    const known = endingsOf(id);
    const isOver = request.state === "done";
    return known.length > 0 || !isOver ? known : [{ at: updatedAt, conclusion: request.conclusion }];
  }

  function lookAtRequest(thread: Thread) {
    const { id, title, project, startedAt, request } = thread;
    const endings = allEndings(thread);
    const left = reasonOf(thread, endings);
    const isOver = ({ at, until }: Ending) => dayOf(at) <= sunday && (!until || dayOf(until) > sunday);
    const ending = endings.findLast(isOver);
    // It isn't through as long as nobody has looked at the result, or a pull request is open.
    const isOpen = left !== null && !ending?.until;
    const item = { title, request: id, expert: request.expert, project };
    if (ending && !isOpen) return isIn(ending.at) ? { ended: { ...item, conclusion: ending.conclusion, endedAt: ending.at } } : {};
    if (dayOf(startedAt) > sunday) return {};
    return { left: { ...item, ...standing(left, endings.find(({ at }) => dayOf(at) > sunday)) } };
  }

  function lookAtTask(task: Task) {
    const { id, title, asker, due, doneAt } = task;
    const thread = byId.get(task.help?.request ?? "");
    const project = task.project ?? thread?.project;
    const work = thread && { request: thread.id, expert: thread.request.expert, conclusion: thread.request.conclusion };
    const item = { title, task: id, ...work, asker: asker || undefined, project, due: due ?? undefined };
    if (doneAt && dayOf(doneAt) <= sunday) return isIn(doneAt) ? { ended: { ...item, endedAt: doneAt } } : {};
    // What isn't due yet is planned, and not left over.
    const isLate = due !== null && (isCurrent ? due < today : due <= sunday);
    const hasBegun = dayOf(task.createdAt) <= sunday && (isLate || (thread && dayOf(thread.startedAt) <= sunday));
    if (!hasBegun) return {};
    if (doneAt) return { left: { ...item, ...standing(null, { at: doneAt }) } };
    const reason = thread && reasonOf(thread, allEndings(thread));
    const isLateNow = due !== null && due < today;
    // Once the expert has ended, the user still has to check what has come of it.
    const how = { since: thread?.updatedAt, ...reason, left: reason?.left ?? "look" } as const;
    return { left: { ...item, ...standing(isLateNow && how.left !== "waiting" ? { ...how, left: "late" } : how) } };
  }

  const all: { ended?: WeekItem; left?: WeekItem }[] = [
    ...threads
      .filter(({ id, request }) => !request.trigger && !ofTasks.has(id))
      .map(lookAtRequest),
    ...tasks.map(lookAtTask),
    // Automatic work comes every day, so only what needs the user is told apart from its runs.
    ...threads
      .filter(({ request }) => request.trigger && !request.problem && !request.stopped)
      .map(lookAtRequest)
      .map(({ left }) => (left?.left === "waiting" || left?.left === "pull" ? { left } : {})),
  ];
  const rank = ({ left }: WeekItem) => (left ? reasonsLeft.indexOf(left) : reasonsLeft.length);
  return {
    monday,
    isCurrent,
    ended: all.flatMap(({ ended }) => ended ?? []).sort((a, b) => b.endedAt!.localeCompare(a.endedAt!)),
    left: all
      .flatMap(({ left }) => left ?? [])
      .filter(({ project }) => project === undefined || !isPutAway(project))
      .sort((a, b) => rank(a) - rank(b)),
    automatic: listRuns(threads, triggers, isIn),
  };
}

type Standing = Pick<WeekItem, "left" | "since" | "question">;

/** How something that was left stands now */
function standing(now: Standing | null, later?: Ending): Standing & Pick<WeekItem, "endedAt" | "conclusion"> {
  if (later) return { endedAt: later.at, ...(later.conclusion && { conclusion: later.conclusion }) };
  return { endedAt: null, ...now };
}

/** Why a request isn't through. null if it is */
function reasonOf({ updatedAt, inquiry, request }: Thread, endings: Ending[]): (Standing & { left: ReasonLeft }) | null {
  const group = groupOf(request);
  if (group === "done" || group === "tidied") return null;
  if (group === "waiting") return { left: "waiting", since: updatedAt, question: inquiry?.questions[0]?.question };
  if (group === "look") return { left: request.unopened ? "look" : "pull", since: endings.at(-1)?.at ?? updatedAt };
  return { left: "working", since: request.since ?? updatedAt };
}

function listRuns(threads: Thread[], triggers: TriggerHistory[], isIn: (iso: string) => boolean): WeekRuns[] {
  const started = Map.groupBy(
    threads.filter(({ request, startedAt }) => request.trigger && isIn(startedAt)),
    ({ request }) => request.trigger!,
  );
  const isGone = (id: string) => !triggers.some((trigger) => trigger.id === id);
  const gone = [...started].flatMap(([id, [thread]]) => {
    if (!thread || !isGone(id)) return [];
    const { title, project, request } = thread;
    return { id, title, project, expert: request.expert!, failed: [] };
  });
  return [...triggers, ...gone].flatMap(({ failed, ...trigger }) => {
    const runs = [
      ...(started.get(trigger.id) ?? []).map(toRun),
      ...failed.filter(({ at }) => isIn(at)).map((run): WeekRun => ({ ...run, state: "stopped" })),
    ];
    return runs.length > 0 ? { ...trigger, runs: runs.sort((a, b) => a.at.localeCompare(b.at)) } : [];
  });
}

function toRun({ id, startedAt, request: { state, problem, stopped } }: Thread): WeekRun {
  const isWorking = state === "working" || state === "queued";
  const isStopped = !isWorking && (problem || stopped);
  return { at: startedAt, chatId: id, problem, state: isStopped ? "stopped" : isWorking ? "working" : state };
}
