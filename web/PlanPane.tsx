import type { Meeting } from "../shared/calendar.ts";
import { minutesOf, toTime } from "../shared/days.ts";
import { nextWorkday, type Block } from "../shared/plan.ts";
import { Edge } from "./Edge.tsx";
import { useTexts } from "./language.ts";
import { PageMain } from "./PageMain.tsx";
import { tasksLink } from "./place.ts";
import { useTaskTexts } from "./taskTexts.ts";
import type { Board } from "./useBoard.ts";

/** Today and the next working day, beside the conversation with tsukibito */
export function PlanPane({ board }: { board: Board }) {
  const texts = useTexts().brief;
  const { today, situation } = board;
  const next = nextWorkday(today, situation);
  return (
    <aside className="half panel pane plan" aria-label={texts.plan}>
      <Edge of="pane" />
      <header>
        <h2>{texts.plan}</h2>
      </header>
      <div className="scroll">
        <Day day={today} board={board} />
        {next && <Day day={next} board={board} />}
      </div>
    </aside>
  );
}

/** The meetings and the plan of one day */
export function DayPage({ day, board }: { day?: string; board: Board }) {
  const texts = useTexts().tasks;
  return (
    <PageMain>
      <div className="column">
        <Day day={day ?? board.today} board={board} />
        <p>
          <a href={tasksLink("calendar")}>{texts.views.calendar}</a>
        </p>
      </div>
    </PageMain>
  );
}

type Row = { from: number; to: number } & ({ meeting: Meeting } | { block: Block });

function Day({ day, board }: { day: string; board: Board }) {
  const { texts, nameDay, nameDue, nameDuration } = useTaskTexts();
  const { nothingPlanned } = useTexts().brief;
  const { plan, situation, today, late } = board;
  const { shortage } = plan;
  const blocks = plan.days.find((each) => each.day === day)?.blocks ?? [];
  const meetings = situation.meetings.filter((meeting) => meeting.day === day);
  const rows: Row[] = [
    ...meetings.filter(({ allDay }) => !allDay).map((meeting) => ({ from: meeting.from, to: meeting.to, meeting })),
    ...blocks.map((block) => ({ from: block.from, to: block.to, block })),
  ].sort((a, b) => a.from - b.from || a.to - b.to);
  const isOver = ({ to }: Row) => day === today && to <= minutesOf(situation.now);

  return (
    <section className="day-plan">
      <h2 className="day-name">
        {nameDay(day)}{" "}
        {shortage?.due === day && (
          <small className="alert">{texts.missing(nameDuration(shortage.minutes), nameDue(shortage))}</small>
        )}
      </h2>
      {meetings.filter(({ allDay }) => allDay).map(({ title }, index) => <p key={index} className="small dim">{title}</p>)}
      {rows.length === 0 && <p className="dim">{nothingPlanned}</p>}
      <ul>
        {rows.map((row) => (
          <li key={`${row.from} ${"block" in row ? row.block.task.id : row.meeting.title}`} className={isOver(row) ? "over" : undefined}>
            <time>
              {toTime(row.from)}–{toTime(row.to)}
            </time>
            {"block" in row ? (
              <div>
                <a href={tasksLink("list", row.block.task.id)}>{row.block.task.title}</a>
                <small className={late.has(row.block.task) ? "alert" : "dim"}>
                  {[row.block.task.asker, nameDue(row.block.task)].filter(Boolean).join(" · ")}
                </small>
              </div>
            ) : (
              <div className="meeting">{row.meeting.title || texts.busy}</div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
