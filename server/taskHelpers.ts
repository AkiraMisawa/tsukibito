import { localDay } from "../shared/days.ts";
import { readingWords } from "../shared/locales/reading.ts";
import type { TaskDraft, TaskHelper } from "../shared/tasks.ts";
import type { Experts } from "./experts.ts";
import type { Projects } from "./projects.ts";
import type { Requests } from "./requests.ts";
import type { Tasks } from "./tasks.ts";
import type { Triggers } from "./triggers.ts";
import type { UsageLog } from "./usageLog.ts";
import { normalize } from "./words.ts";

/** How much a word says about a field, depending on where it stands */
const IN_NAME = 3;
const IN_DESCRIPTION = 2;
const ELSEWHERE = 1;
/** The title says better than the message what a task is about. */
const IN_TITLE = 2;
/** A single word of the message that is somewhere in the knowledge isn't enough. */
const ENOUGH = 3;

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
/** Japanese writes with Hiragana what holds a sentence together. Numbers are mostly dates. */
const SAYS_LITTLE = /^[\p{Script=Hiragana}\d]*$/u;
const PLURAL = /(?<=^[a-z]{3,})s$/;
const COMMON = new Set(
  Object.values(readingWords).flatMap(({ common }) => common.split(" ").map(simplify)),
);

type Sources = {
  experts: Experts;
  projects: Projects;
  requests: Requests;
  tasks: Tasks;
  triggers: Triggers;
  usage: UsageLog;
  /** How much the tasks that experts begin by themselves may use per day */
  tokensPerDay: () => number;
};

/** What an expert who may take tasks knows, as words with their weight */
type Field = { expert: string; words: Map<string, number> };

/** Finds experts for the tasks of the user, without a model. */
export class TaskHelpers {
  readonly #from: Sources;

  constructor(sources: Sources) {
    this.#from = sources;
  }

  /** For each task the expert whose field fits it best, or null if none or several do */
  find(tasks: TaskDraft[], now = new Date()): (TaskHelper | null)[] {
    const all = this.#fields();
    return tasks.map((task) => this.#choose(task, all, now));
  }

  #choose(task: TaskDraft, all: Field[], now: Date): TaskHelper | null {
    const [title, message] = [tellingWords(task.title), tellingWords(task.source)];
    const fields = all.filter(({ expert }) => this.#isIn(task.project, expert));
    const scores = fields.map(({ expert, words }) => {
      let score = 0;
      for (const word of new Set([...title, ...message])) {
        // What several experts know says less about each of them.
        const known = fields.filter(({ words }) => words.has(word)).length;
        score += ((words.get(word) ?? 0) * (title.has(word) ? IN_TITLE : 1)) / (known || 1);
      }
      return { expert, score };
    });
    const [best, next] = scores.sort((a, b) => b.score - a.score);
    if (!best || best.score < ENOUGH || best.score === next?.score) return null;
    const { expert } = best;
    const canBegin = !task.start || task.start <= localDay(now);
    const starts = canBegin && this.#from.tasks.modeOf(expert) === "auto" && this.mayStart(now);
    return { expert, starts };
  }

  /** Whether experts may begin with tasks without being asked */
  mayStart(now = new Date()): boolean {
    return !this.#from.triggers.paused && this.#spent(now) < this.#from.tokensPerDay();
  }

  /** The number of tokens per day, if it is used up */
  usedUp(now = new Date()): number | null {
    const limit = this.#from.tokensPerDay();
    return this.#spent(now) >= limit ? limit : null;
  }

  /** What tasks have used today that experts have begun by themselves */
  #spent(now: Date): number {
    const { usage, requests } = this.#from;
    const today = localDay(now);
    // Without its conversation, nobody knows what a run was for. Then it counts, to be safe.
    return usage
      .read(today.slice(0, "yyyy-mm".length))
      .filter(({ day, automatic, chatId }) => day === today && automatic && !requests.get(chatId)?.trigger)
      .reduce((sum, { input, output }) => sum + input + output, 0);
  }

  /** Whether an expert can work for a project now */
  #isIn(project: string | null, expert: string): boolean {
    const { projects } = this.#from;
    if (project === null) return true;
    if (!projects.has(project) || projects.stateOf(project) !== "active") return false;
    return projects.includes(project, expert);
  }

  #fields(): Field[] {
    const { experts, requests, tasks } = this.#from;
    const done = Map.groupBy(
      requests.all.map(([, record]) => record).filter(({ done }) => done),
      ({ expert }) => expert,
    );
    return experts
      .list()
      .filter(({ id, problem }) => !problem && tasks.modeOf(id) !== "never")
      .map(({ id, name, description }) => {
        const past = done.get(id)?.map(({ title = "" }) => title) ?? [];
        return {
          expert: id,
          words: new Map(
            [
              [[experts.get(id).index, ...past].join("\n"), ELSEWHERE] as const,
              [description, IN_DESCRIPTION] as const,
              [`${id} ${name}`, IN_NAME] as const,
            ].flatMap(([text, weight]) => [...tellingWords(text)].map((word) => [word, weight])),
          ),
        };
      });
  }
}

function tellingWords(text: string): Set<string> {
  // "P&L" is one word.
  const joined = normalize(text).replace(/(?<=\w)&(?=\w)/g, "");
  const words = [...segmenter.segment(joined)]
    .filter(({ isWordLike }) => isWordLike)
    .map(({ segment }) => simplify(segment))
    .filter((word) => word.length > 1 && !SAYS_LITTLE.test(word) && !COMMON.has(word));
  return new Set(words);
}

/** Makes "trades" and "trade" the same word. */
function simplify(word: string): string {
  return word.replace(PLURAL, "");
}
