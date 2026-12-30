import { useState, type ReactNode } from "react";
import { composeBrief, type Brief, type BriefPart } from "../shared/brief.ts";
import type { ChatSummary } from "../shared/chat.ts";
import type { Way } from "../shared/conditions.ts";
import { localDay, minutesOf, toTime } from "../shared/days.ts";
import { makePlan, plannedAt, putOff } from "../shared/plan.ts";
import type { Task, TaskEdit } from "../shared/tasks.ts";
import { answerInquiry, changeTask, closeInquiry } from "./api.ts";
import { BlockedCard } from "./BlockedCard.tsx";
import { InquiryCard } from "./InquiryCard.tsx";
import { useTexts } from "./language.ts";
import { Line } from "./Messages.tsx";
import { usePeople, workerOn } from "./people.ts";
import { briefSettingsLink, chatLink, pageLink, tasksLink, weekLink } from "./place.ts";
import type { Said } from "./replies.ts";
import { ChatList } from "./StartPage.tsx";
import { TaskEdits } from "./TaskEdits.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";
import type { Overview } from "./useOverview.ts";
import { describeCount } from "./weekTexts.ts";

/** More of them are in the table with all requests. */
const MOST_ENDED = 6;

/** What the user has put off in the brief of a day. The brief is another element once they have written something. */
const putOffOn = new Map<string, TaskEdit[]>();

/** What tsukibito would tell now. It changes until the user says something on this day. */
export function briefOf({ tasks, situation, lastWeek, brief: { parts } }: Board, { current }: Overview): Brief {
  return composeBrief({ chats: current, tasks, situation, parts, lastWeek });
}

/** Whether the user answers a question where the brief shows it */
export function asksInBrief({ at, parts, inquiries }: Brief, inquiry: string): boolean {
  return localDay(new Date(at)) === localDay(new Date()) && parts.includes("decisions") && inquiries.includes(inquiry);
}

type Props = {
  brief: Brief;
  /** Cards of what tsukibito proposes besides. They are not kept in the conversation. */
  proposals?: ReactNode[];
  /** The conversation that it stands in. null if nothing has been said on this day yet */
  chatId: string | null;
  overview: Overview;
  board: Board | null;
  /** The user wants to know more before they answer a question. */
  onAsk: (about: Said) => void;
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
  /** What else to say */
  children?: ReactNode;
};

/**
 * What tsukibito tells at the beginning of a day. What it is about shows how it stands now, and on the
 * same day the user can deal with it right there.
 */
export function BriefView(props: Props) {
  const { brief, proposals = [], chatId, overview, board, onAsk, onChange, onError, children } = props;
  const allTexts = useTexts();
  const texts = allTexts.brief;
  const taskTexts = useTaskTexts();
  const { nameDay, nameDue, nameDuration } = taskTexts;
  const people = usePeople();
  const sentence = useBriefSentence();
  const at = new Date(brief.at);
  const day = localDay(at);
  const isToday = day === localDay(new Date());
  const [edits, setEdits] = useState(putOffOn.get(day) ?? []);
  const { shortage, canWait, overdue, meetings, lastWeek } = brief;
  const { projects } = overview;
  const tasks = board?.tasks ?? [];

  const chatsOf = (ids: string[]) => ids.flatMap((id) => overview.chats.find((chat) => chat.id === id) ?? []);
  const tasksOf = (ids: string[]) => ids.flatMap((id) => tasks.find((task) => task.id === id) ?? []);
  const [waiting] = tasksOf(canWait ? [canWait.task] : []);
  const [ended, working] = [chatsOf(brief.ended), chatsOf(brief.working)];

  async function delay(task: Task, until: string, { open, plan, situation }: Board) {
    const change = putOff(task, until);
    const after = { ...task, ...change };
    const next = makePlan(open.map((one) => (one === task ? after : one)), situation);
    const planned = { before: plannedAt(task, plan), after: plannedAt(after, next) };
    try {
      await changeTask(task.id, change);
      const all = [...edits.filter((edit) => edit.after?.id !== task.id), { before: task, after, planned }];
      putOffOn.set(day, all);
      setEdits(all);
      await onChange();
    } catch (error) {
      onError(error);
    }
  }

  function renderQuestion({ id, request, inquiry }: ChatSummary) {
    if (!inquiry || !asksInBrief(brief, inquiry.id)) return null;
    const { name } = people(workerOn(request));
    const { blocked } = inquiry;
    const place = `${id} inquiry ${inquiry.id}`;
    const answer = (answers: string[], way?: Way) =>
      void answerInquiry(id, inquiry.id, answers, chatId ?? undefined, way).then(onChange).catch(onError);
    const ask = (text: string) => onAsk({ text, name, request: id });
    const onClose = () => void closeInquiry(id, inquiry.id).then(onChange).catch(onError);
    if (!blocked) return <InquiryCard {...{ place, inquiry, onClose }} onAnswer={(answers) => answer(answers)} onAsk={ask} />;
    return (
      <BlockedCard
        {...{ place, blocked, onClose }}
        onAnswer={(text, way) => answer([text], way)}
        look={{ href: chatLink(id) }}
        onAsk={ask}
      />
    );
  }

  /** Leads to the message for whoever asked for what an expert has done. */
  function renderMessage({ id }: ChatSummary) {
    const task = tasks.find(({ help, doneAt }) => !doneAt && help?.request === id && help.reply);
    return task && <a href={tasksLink("list", task.id)}>{taskTexts.texts.helper.reply(task.asker)}</a>;
  }

  function renderTime() {
    const canPutOff = canWait && waiting && !waiting.doneAt && (waiting.due ?? "") < canWait.day;
    return (
      <>
        {overdue.length > 0 && (
          <ul className="brief">
            {tasksOf(overdue).map((task) => (
              <li key={task.id}>
                <a href={tasksLink("list", task.id)}>{task.title}</a>
                <span className="dim">{task.doneAt ? allTexts.states.done : nameDue(task)}</span>
              </li>
            ))}
          </ul>
        )}
        {canWait && waiting && (
          <p>{texts.canWait(waiting.title, nameDuration(waiting.minutes), nameDay(canWait.day))}</p>
        )}
        {isToday && shortage && (
          <p className="choices">
            {canPutOff ? (
              <button type="button" onClick={() => void delay(waiting, canWait.day, board!)}>
                {texts.putOff(nameDay(canWait.day))}
              </button>
            ) : (
              <a href={tasksLink()}>{taskTexts.texts.seePlan}</a>
            )}
          </p>
        )}
        {edits.length > 0 && <TaskEdits edits={edits} tasks={tasks} onChange={onChange} onError={onError} />}
      </>
    );
  }

  function renderToday() {
    const facts = [
      meetings && texts.meetings(meetings.count, toTime(meetings.first.from), meetings.first.title),
      brief.tasks && texts.tasks(brief.tasks.count, toTime(brief.tasks.end)),
    ].filter(Boolean);
    return (
      <>
        {facts.length > 0 && (
          <p>
            {facts.join(" ")} {isToday && <a href={tasksLink()}>{taskTexts.texts.seePlan}</a>}
          </p>
        )}
        {working.length > 0 && <ChatList chats={working} projects={projects} namesProject />}
      </>
    );
  }

  /** null for what there is nothing to tell about */
  const contents: Record<BriefPart, ReactNode> = {
    decisions: brief.decisions.length > 0 && (
      <ChatList chats={chatsOf(brief.decisions)} projects={projects} namesProject more={renderQuestion} />
    ),
    week: lastWeek && (
      <>
        <p>{describeCount(lastWeek, false, allTexts)}</p>
        <p>
          <a href={weekLink(lastWeek.monday)}>{texts.lookBack}</a>
        </p>
      </>
    ),
    time: (shortage || overdue.length > 0 || edits.length > 0) && renderTime(),
    ended: ended.length > 0 && (
      <>
        <ChatList chats={ended.slice(0, MOST_ENDED)} projects={projects} namesProject more={renderMessage} />
        {ended.length > MOST_ENDED && <a href={pageLink("requests")}>{allTexts.home.all}</a>}
      </>
    ),
    today: (meetings || brief.tasks || working.length > 0) && renderToday(),
  };
  const nameOf = (part: BriefPart) =>
    part === "time" && !shortage && overdue.length > 0 ? texts.overdue : texts.parts[part];

  return (
    <Line
      person={people()}
      note={
        <>
          {toTime(minutesOf(at))} · {texts.withoutModel}
          {isToday && (
            <>
              {" · "}
              <a className="plain" href={briefSettingsLink}>{texts.settings}</a>
            </>
          )}
        </>
      }
    >
      <p>{sentence(brief, proposals.length)}</p>
      {children}
      {brief.parts.map(
        (part) =>
          contents[part] && (
            <section key={part}>
              <h2 className="label">{nameOf(part)}</h2>
              {contents[part]}
            </section>
          ),
      )}
      {proposals.length > 0 && (
        <section>
          <h2 className="label">{texts.proposals}</h2>
          {proposals}
        </section>
      )}
    </Line>
  );
}

/** The brief in one or two sentences, for its beginning and for the notification */
export function useBriefSentence(): (brief: Brief, proposals: number) => string {
  const { brief: texts, home } = useTexts();
  const { texts: tasks, nameDue, nameDuration } = useTaskTexts();
  return ({ at, parts, decisions, shortage, tasks: planned }, proposals) => {
    const hour = new Date(at).getHours();
    const time = shortage ? tasks.missing(nameDuration(shortage.minutes), nameDue(shortage)) : planned && texts.inTime;
    return [
      texts.greetings[hour < 11 ? "morning" : hour < 18 ? "afternoon" : "evening"],
      parts.includes("decisions") && home.decisions(decisions.length + proposals),
      parts.includes("time") && time,
    ]
      .filter(Boolean)
      .join(" ");
  };
}
