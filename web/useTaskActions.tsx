import { useEffect, useState, type ReactNode } from "react";
import type { Task, TaskDraft } from "../shared/tasks.ts";
import { addTask, changeTask, deleteTask, setDayOff, type TaskChange } from "./api.ts";
import { useTaskTexts } from "./taskTexts.ts";

const NEWS_MS = 12_000;

/** What has just happened, how to take it back, and a text to tell others */
type News = { text: string; undo?: () => Promise<unknown>; copy?: { label: string; text: string } };

export type TaskActions = {
  /** Each returns whether it worked. */
  add: (draft: TaskDraft) => Promise<boolean>;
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

/** What the user can do with tasks. Put `news` on the page. */
export function useTaskActions(
  onChange: () => Promise<void>,
  onError: (error: unknown) => void,
): { actions: TaskActions; news: ReactNode } {
  const { texts, nameDay, nameDue } = useTaskTexts();
  const [news, setNews] = useState<News | null>(null);

  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(null), NEWS_MS);
    return () => clearTimeout(timer);
  }, [news]);

  async function run(work: () => Promise<unknown>, news: News | null = null): Promise<boolean> {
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
    add(draft) {
      let id: string;
      return run(async () => (id = await addTask(draft)), {
        text: texts.added(draft.title, nameDue(draft)),
        undo: () => deleteTask(id),
      });
    },
    change: (task, change) => run(() => changeTask(task.id, change)),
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
      const { id, createdAt, doneAt, ...draft } = task;
      return run(() => deleteTask(id), {
        text: texts.deleted(task.title),
        undo: () => addTask(draft),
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
