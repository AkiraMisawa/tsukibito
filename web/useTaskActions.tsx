import { useEffect, useState, type ReactNode, type SetStateAction } from "react";
import type { Task, TaskDraft, TaskHelp, TaskHelper } from "../shared/tasks.ts";
import {
  addTask,
  changeTask,
  deleteTask,
  giveTask,
  setDayOff,
  takeBackTask,
  type TaskChange,
} from "./api.ts";
import { usePeople } from "./people.ts";
import { useTaskTexts } from "./taskTexts.ts";

const NEWS_MS = 12_000;

/** What has just happened, how to take it back, and a text to tell others */
type News = { text: string; undo?: () => Promise<unknown>; copy?: { label: string; text: string } };

export type TaskActions = {
  /** Each returns whether it worked. */
  add: (draft: TaskDraft, helper: TaskHelper | null) => Promise<boolean>;
  /** Has an expert do it. */
  give: (task: Task, expert: string) => Promise<boolean>;
  /** `reply` is what the user has made of the message. It comes back with the rest. */
  takeBack: (task: Task, reply?: string) => Promise<boolean>;
  /** The user sends the message by themselves, and has nothing else left to do. */
  copyAndFinish: (task: Task, reply: string) => Promise<boolean>;
  /** Without news, because the user sees the change where it was made */
  change: (task: Task, change: TaskChange) => Promise<boolean>;
  changeDue: (
    task: Task,
    change: Pick<TaskDraft, "due" | "dueTime" | "source">,
  ) => Promise<boolean>;
  setDone: (task: Task, done: boolean) => Promise<boolean>;
  move: (task: Task, day: string) => Promise<boolean>;
  /** Forgets the days that the user has chosen. */
  letPlanChoose: (tasks: Task[]) => Promise<boolean>;
  remove: (task: Task) => Promise<boolean>;
  setDayOff: (day: string, off: boolean) => Promise<boolean>;
  copy: (text: string) => Promise<boolean>;
};

/** Work that was stopped before doesn't come back. */
function hasResult(help?: TaskHelp): help is TaskHelp {
  return help?.minutes !== undefined;
}

/** What the user can do with tasks. Put `news` on the page. */
export function useTaskActions(
  onChange: () => Promise<void>,
  onError: (error: unknown) => void,
): { actions: TaskActions; news: ReactNode } {
  const { texts, nameDay, nameDue } = useTaskTexts();
  const people = usePeople();
  const [news, setNews] = useState<News | null>(null);

  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(null), NEWS_MS);
    return () => clearTimeout(timer);
  }, [news]);

  async function run(
    work: () => Promise<unknown>,
    news: SetStateAction<News | null> = null,
  ): Promise<boolean> {
    try {
      await work();
      setNews(news);
      await onChange();
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  }

  const copy = (text: string, more: Partial<News> = {}) =>
    run(() => navigator.clipboard.writeText(text), { ...more, text: texts.copied });

  const actions: TaskActions = {
    async add(draft, helper) {
      let id = "";
      const undo = () => deleteTask(id);
      const text = texts.added(draft.title, nameDue(draft));
      const added = await run(async () => (id = await addTask(draft)), { text, undo });
      if (added && helper) {
        const begins = texts.helper.begun(people(helper.expert).name);
        await run(() => giveTask(id, helper), { text: `${text} ${begins}`, undo });
      }
      // The task is in the plan, even if the expert can't begin.
      return added;
    },
    give: (task, expert) =>
      run(() => giveTask(task.id, { expert, starts: false }), {
        text: texts.helper.begun(people(expert).name),
        undo: () => takeBackTask(task.id),
      }),
    takeBack({ id, title, help, minutes }, reply) {
      const undo =
        hasResult(help) && (() => changeTask(id, { help: { ...help, reply }, minutes }));
      return run(() => takeBackTask(id), {
        text: texts.helper.takenBack(title),
        ...(undo && { undo }),
      });
    },
    async copyAndFinish({ id, title }, reply) {
      const finish = async () => {
        await navigator.clipboard.writeText(reply);
        await changeTask(id, { reply, done: true });
      };
      return run(finish, {
        text: texts.helper.copiedAndFinished(title),
        undo: () => changeTask(id, { done: false }),
      });
    },
    // A field is also saved when the user clicks on something that has news.
    change: (task, change) => run(() => changeTask(task.id, change), (news) => news),
    changeDue(task, change) {
      const { due, dueTime, source } = task;
      return run(() => changeTask(task.id, change), {
        text: texts.dueChanged(task.title, nameDue(change)),
        undo: () => changeTask(task.id, { due, dueTime, source }),
      });
    },
    setDone(task, done) {
      const { id, title, asker } = task;
      const news = {
        text: texts.finished(title),
        undo: () => changeTask(id, { done: false }),
        ...(asker && { copy: { label: texts.tell(asker), text: texts.tellText(asker, title) } }),
      };
      return run(() => changeTask(id, { done }), done ? news : null);
    },
    move(task, day) {
      const { id, title, day: before, start } = task;
      // The user wants it on that day, so it has to be possible then.
      const change = { day, start: start && start > day ? null : start };
      return run(() => changeTask(id, change), {
        text: texts.moved(title, nameDay(day)),
        undo: () => changeTask(id, { day: before, start }),
      });
    },
    letPlanChoose(tasks) {
      const chosen = tasks.filter(({ day }) => day);
      const choose = (dayOf: (task: Task) => string | null) => () =>
        Promise.all(chosen.map((task) => changeTask(task.id, { day: dayOf(task) })));
      return run(
        choose(() => null),
        { text: texts.daysForgotten, undo: choose(({ day }) => day) },
      );
    },
    remove(task) {
      const { id, createdAt, doneAt, help, ...draft } = task;
      return run(() => deleteTask(id), {
        text: texts.deleted(task.title),
        undo: () => addTask({ ...draft, help: hasResult(help) ? help : undefined }),
      });
    },
    setDayOff: (day, off) => run(() => setDayOff(day, off)),
    copy,
  };

  return {
    actions,
    news: (
      <div className="toast" role="status">
        {news && (
          <>
            <span>{news.text}</span>
            {news.copy && (
              <button
                type="button"
                className="link"
                onClick={() => void copy(news.copy!.text, { undo: news.undo })}
              >
                {news.copy.label}
              </button>
            )}
            {news.undo && (
              <button type="button" className="link" onClick={() => void run(news.undo!)}>
                {texts.undo}
              </button>
            )}
          </>
        )}
      </div>
    ),
  };
}
