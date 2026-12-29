import type { Brief, BriefPart } from "../shared/brief.ts";
import type { ChatSummary } from "../shared/chat.ts";
import { toTime } from "../shared/days.ts";
import type { Task } from "../shared/tasks.ts";

/** How many of each kind the model hears of. The user sees all of them. */
const MOST = 10;

/** What the brief has told the user, so that the model knows what an answer to it means. */
export function describeBrief(brief: Brief, { chats, tasks }: { chats: ChatSummary[]; tasks: Task[] }): string[] {
  const { parts, decisions, overdue, shortage, canWait, ended, tasks: planned, meetings } = brief;
  const name = (id: string) => `"${oneLine(chats.find((chat) => chat.id === id)!.title)}" (${id})`;
  const nameTask = (id: string) => {
    const task = tasks.find((task) => task.id === id);
    return task ? [`"${oneLine(task.title)}"`] : [];
  };
  const list = (label: string, names: string[]) => (names.length > 0 ? [`${label}: ${names.slice(0, MOST).join(", ")}`] : []);
  const lines: Record<BriefPart, string[]> = {
    decisions: list("Waits for a decision of the user", decisions.map(name)),
    time: [
      ...list("Tasks that are overdue", overdue.flatMap(nameTask)),
      ...(shortage ? [`${shortage.minutes} minutes are missing until ${shortage.due}`] : []),
      ...(canWait ? list(`Leaves enough time if put off to ${canWait.day}`, nameTask(canWait.task)) : []),
    ],
    ended: list("Has ended", ended.map(name)),
    today: [
      ...(meetings ? [`${meetings.count} meetings, the first at ${toTime(meetings.first.from)}`] : []),
      ...(planned ? [`${planned.count} tasks, until ${toTime(planned.end)}`] : []),
    ],
  };
  const told = parts.flatMap((part) => lines[part]);
  return told.length > 0 ? ["At the beginning of the day, the app has told the user:", ...told] : [];
}

const oneLine = (text: string) => text.replace(/\s+/g, " ");
