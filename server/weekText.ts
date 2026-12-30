import { addDays, localDay } from "../shared/days.ts";
import { explain } from "../shared/problems.ts";
import { en } from "../shared/locales/en.ts";
import { oneLine } from "../shared/plainText.ts";
import { shortId } from "../shared/requestId.ts";
import type { ReasonLeft, Week, WeekItem, WeekRun } from "../shared/week.ts";
import { normalize, wordsOf } from "../shared/words.ts";

/** What the model gets at most of each kind. The user sees all of it. */
const MOST = 60;

const LEFT: Record<ReasonLeft, string> = {
  waiting: "waits for the user",
  late: "overdue",
  look: "the user has to look at the result",
  pull: "its pull request is open",
  working: "in progress",
};

type Wanted = {
  /** Words that must all be in a line */
  words: string;
  /** Names of projects by their ids */
  projects: Map<string, string>;
};

/** A week for the model, a line for each thing */
export function describeWeek({ monday, isCurrent, ended, left, automatic }: Week, { words, projects }: Wanted): string {
  const wanted = wordsOf(words);
  const isWanted = (line: string) => wanted.every((word) => normalize(line).includes(word));
  const nameProject = (id: string | undefined) => id && (projects.get(id) ?? id);

  function describe(item: WeekItem): string {
    const { title, request, expert, asker, project } = item;
    const who = request ? `${expert ?? "you"} (${shortId(request)})` : "the user alone";
    const parts = [title, who, asker && `asked by ${asker}`, nameProject(project), standing(item), item.question ?? item.conclusion];
    return parts.flatMap((part) => (part ? oneLine(part) : [])).join(" | ");
  }
  function standing({ endedAt, left, due }: WeekItem): string {
    if (endedAt) return `ended ${localDay(new Date(endedAt))}`;
    return left === "late" ? `${LEFT.late}, was due ${due}` : LEFT[left!];
  }
  function list(name: string, all: string[]): string[] {
    const lines = all.filter(isWanted);
    if (lines.length === 0) return [];
    const more = lines.length > MOST ? `, ${MOST} of them here` : "";
    return [`${name} (${lines.length}${more}):`, ...lines.slice(0, MOST)];
  }
  const runs = automatic.map(({ title, expert, project, runs }) => {
    const stopped = runs.filter(({ state }) => state === "stopped").map(describeStop);
    return [title, expert, nameProject(project), `ran ${runs.length} times`, ...stopped].filter(Boolean).join(" | ");
  });

  const found = [
    ...list("Ended", ended.map(describe)),
    ...list(isCurrent ? "Left now" : "Left at the end of the week, and how it stands now", left.map(describe)),
    ...list("Automatic work", runs),
  ];
  const span = `Week from ${monday} to ${addDays(monday, 6)}${isCurrent ? ", which isn't over yet" : ""}`;
  return [span, ...(found.length > 0 ? found : ["Nothing found"])].join("\n");
}

function describeStop({ at, problem }: WeekRun): string {
  return `stopped ${localDay(new Date(at))}: ${problem ? explain(en, problem) : "by the user"}`;
}
