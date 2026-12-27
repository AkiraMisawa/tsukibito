import { useMemo } from "react";
import type { Project } from "../shared/projects.ts";
import type { Task } from "../shared/tasks.ts";
import { formatMoment, toMinute } from "./dates.ts";
import { Grid, type Column } from "./Grid.tsx";
import { useLanguage } from "./language.ts";
import { tasksLink } from "./place.ts";
import { useTaskTexts } from "./taskTexts.ts";

const MAX_ROWS = 15;

type Props = { tasks: Task[]; projects: Project[] };

/** Everything that was finished, as a table */
export default function FinishedTasks({ tasks, projects }: Props) {
  const { texts } = useTaskTexts();
  const language = useLanguage();
  const names = projects.map(({ id, name }) => [id, name] as const);

  const columns = useMemo((): Column<Task>[] => {
    const { title, asker, due, project } = texts.fields;
    const nameOf = new Map(names);
    const day = (value: string | number) =>
      new Date(`${value}T12:00:00`).toLocaleDateString(language, { dateStyle: "medium" });
    return [
      {
        name: "title",
        header: title,
        value: ({ title }) => title,
        link: ({ id }) => tasksLink("finished", id),
        least: 200,
        share: 1,
      },
      { name: "asker", header: asker, value: ({ asker }) => asker || texts.self, least: 132 },
      ...(names.length > 0
        ? [
            {
              name: "project",
              header: project,
              value: ({ project }: Task) => project && nameOf.get(project),
              least: 132,
              from: 760,
            },
          ]
        : []),
      { name: "due", header: due, value: ({ due }) => due, format: day, least: 132, from: 620 },
      {
        name: "doneAt",
        header: texts.finishedAt,
        value: ({ doneAt }) => toMinute(doneAt!),
        format: (value) => formatMoment(String(value), language),
        least: 132,
        from: 420,
      },
    ];
  }, [texts, language, JSON.stringify(names)]);

  if (tasks.length === 0) return <p className="dim">{texts.noneFinished}</p>;
  return <Grid label={texts.views.finished} rows={tasks} columns={columns} maxRows={MAX_ROWS} />;
}
