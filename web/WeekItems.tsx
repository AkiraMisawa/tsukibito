import type { ReactNode } from "react";
import type { ChatSummary, ExpertRequest } from "../shared/chat.ts";
import { minutesOf, toTime } from "../shared/days.ts";
import type { Project, ProjectFile } from "../shared/projects.ts";
import type { WeekItem } from "../shared/week.ts";
import { Crew } from "./Crew.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { MadeParts } from "./Made.tsx";
import { crewOf, usePeople } from "./people.ts";
import { chatLink, tasksLink } from "./place.ts";
import { describeStep, madeIn } from "./requests.ts";
import { Mark, StateMark } from "./State.tsx";
import { useTaskTexts } from "./taskTexts.ts";
import { dayOf, describeSince, nameWeekday } from "./weekTexts.ts";

/** What the screen knows besides about what is in a week */
export type Known = {
  /** The requests by their ids, with what their parts have made */
  threads: Map<string, ChatSummary & { request: ExpertRequest }>;
  projects: Project[];
  /** What the projects keep, by their ids */
  files: Map<string, ProjectFile[]>;
};

type ListProps = Known & { items: WeekItem[] };

/** What isn't through, or wasn't at the end of an earlier week. Then each says what has become of it. */
export function LeftList({ items, isCurrent, ...known }: ListProps & { isCurrent: boolean }) {
  const allTexts = useTexts();
  const texts = allTexts.week;
  const language = useLanguage();
  const { fullDay } = useTaskTexts();

  function describe(item: WeekItem): ReactNode {
    const { left, due, task, project, question } = item;
    const thread = known.threads.get(item.request ?? "");
    switch (left) {
      case "late":
        return texts.wasDue(fullDay(due!));
      case "look":
        return task && !thread?.request.unopened ? texts.toCheck : texts.toLook;
      case "pull":
        return texts.toMerge;
      default:
        return (thread && describeStep(thread, known.projects.find(({ id }) => id === project), allTexts)) || question;
    }
  }

  function renderItem(item: WeekItem) {
    const { left, endedAt, since } = item;
    if (!left || endedAt) {
      const text = endedAt && texts.endedLater(fullDay(dayOf(endedAt)));
      return <Item {...known} item={item} mark={<StateMark state="done" />} text={text} />;
    }
    const mark = left === "waiting" || left === "working" ? <StateMark state={left} /> : <Mark look={left === "late" ? "late" : "look"} label={left === "late" ? texts.late : texts.toSee} />;
    return (
      <Item
        {...known}
        item={item}
        mark={mark}
        text={isCurrent ? describe(item) : <>{texts.stillLeft} {describe(item)}</>}
        needsUser={left === "waiting" || left === "late"}
        time={isCurrent && left !== "late" && since && describeSince(since, language, fullDay, allTexts)}
      />
    );
  }

  return <ul className="week-items">{items.map((item) => <li key={item.request ?? item.task}>{renderItem(item)}</li>)}</ul>;
}

/** What has ended, by days with the latest first, or by projects */
export function EndedList({ items, by, ...known }: ListProps & { by: "day" | "project" }) {
  const texts = useTexts().week;
  const language = useLanguage();
  const { fullDay } = useTaskTexts();
  const { projects } = known;
  const groups =
    by === "day"
      ? [...Map.groupBy(items, ({ endedAt }) => dayOf(endedAt!))].map(([day, items]) => ({ name: fullDay(day), items }))
      : [...projects, undefined]
          .map((project) => ({
            name: project?.name ?? texts.noProject,
            items: items.filter((item) => projects.find(({ id }) => id === item.project) === project),
          }))
          .filter(({ items }) => items.length > 0);

  return groups.map(({ name, items }) => (
    <section key={name} aria-label={name}>
      <h3 className="label">{name}</h3>
      <ul className="week-items">
        {items.map((item) => (
          <li key={item.request ?? item.task}>
            <Item
              {...known}
              item={item}
              mark={<StateMark state="done" />}
              text={item.conclusion}
              namesProject={by === "day"}
              time={by === "day" ? toTime(minutesOf(new Date(item.endedAt!))) : nameWeekday(dayOf(item.endedAt!), language)}
            />
          </li>
        ))}
      </ul>
    </section>
  ));
}

type ItemProps = Known & {
  item: WeekItem;
  mark: ReactNode;
  text?: ReactNode;
  /** Whether the text says what the user has to do */
  needsUser?: boolean;
  time?: ReactNode;
  namesProject?: boolean;
};

function Item({ item, mark, text, needsUser, time, namesProject = true, threads, projects, files }: ItemProps) {
  const { title, request, task, asker, project, endedAt, left } = item;
  const texts = useTexts();
  const people = usePeople();
  const thread = threads.get(request ?? "");
  const home = projects.find(({ id }) => id === project);
  const made = thread && madeIn(thread, files.get(thread.project ?? "") ?? []);
  // A result that the user has to check stands with its task, where they can finish it.
  const isTask = task !== undefined && (!request || left === "late" || left === "look");
  return (
    <>
      {mark}
      <div>
        <a href={isTask ? tasksLink(endedAt ? "finished" : "list", task) : chatLink(request!)}>{title}</a>
        {text && <p className={needsUser ? "needy" : undefined}>{text}</p>}
        <p className="dim small">
          {thread ? <Crew crew={crewOf(thread.request, people)} /> : <span>{request ? people(item.expert).name : texts.tasks.self}</span>}
          {asker && <span>{texts.week.askedBy(asker)}</span>}
          {namesProject && home && <span>{home.name}</span>}
        </p>
        {thread && made && <MadeParts project={thread.project ?? ""} files={made} pullRequests={thread.request.pullRequests} />}
      </div>
      {time && <small className="dim">{time}</small>}
    </>
  );
}
