import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ChatSummary } from "../shared/chat.ts";
import { localDay } from "../shared/days.ts";
import {
  chatLink,
  expertLink,
  isShowable,
  projectLink,
  readPlace,
  resultLink,
  resultsLink,
  tasksLink,
  type Place,
} from "../shared/places.ts";
import { oneLine } from "../shared/plainText.ts";
import { nameOf, OUTSIDE, type Project, type ProjectFile, type SentFile } from "../shared/projects.ts";
import { isMeant } from "../shared/requestId.ts";
import type { Shown, ShownThing } from "../shared/shown.ts";
import type { Task } from "../shared/tasks.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import type { Experts } from "./experts.ts";
import { decodeText } from "./files.ts";
import { listNotes } from "./notes.ts";
import { saysLittle, simplify, split } from "./tellingWords.ts";

/** How many the user can choose from besides the one that opens */
const MAX_OTHERS = 4;
/** In bytes. What is longer, such as data, is found by its name only */
const MAX_SEARCHED = 200_000;
/** How much a word in the name counts, compared with one in what it holds */
const IN_NAME = 2;
/** How much a word counts that doesn't tell what the user means, such as "of", if others do */
const MINOR = 0.1;
/** What the others have to reach of the best one, to be named beside it */
const NEAR = 0.5;
/** What the user most likely wants to see comes first: a result rather than the request that it comes from */
const KINDS: ShownThing["kind"][] = ["file", "request", "task", "note", "talk", "page"];

export type ShowingSources = {
  /** Without the conversation in which the user asks */
  chats: ChatSummary[];
  /** Those whose things can be shown */
  projects: Project[];
  /** The folder of the results that belong to no project. null if they can't be shown */
  outside: string | null;
  filesOf: (project: string) => ProjectFile[];
  /** What was attached in the conversations of a project */
  sentTo: (project: string) => SentFile[];
  tasks: readonly Task[];
  experts: Experts;
};

type Candidate = ShownThing & {
  id?: string;
  /** What it can be found by besides its name */
  text: string;
};

/**
 * Finds what the user wants to see, by its address in the app, its id, or words of its name and of what
 * it holds. Throws what the model can do instead if there is nothing.
 */
export async function findShown(from: ShowingSources, wanted: string): Promise<Omit<Shown, "opens">> {
  const what = wanted.trim();
  const all = await listAll(from);
  if (what.startsWith("#")) {
    const place = readLink(what);
    const link = linkTo(place, what);
    const known = all.find((one) => one.link === link);
    if (known) return { thing: toThing(known), others: [] };
    checkPlace(place, from);
    return { thing: { link, kind: "page", title: "" }, others: [] };
  }
  const byId = all.find(({ id }) => id !== undefined && isMeant(id, what));
  if (byId) return { thing: toThing(byId), others: [] };
  const ranked = rank(all, what);
  // A conversation in which the user wanted to see something has the same words, but isn't what they want.
  const things = ranked.filter(({ kind }) => kind !== "talk");
  const [best, ...others] = things.length > 0 ? things : ranked;
  if (!best) {
    throw new Error(
      `Nothing was opened. No file, request, task or note has any of these words in its name, and no file or note in its text. Try other words once, or find_requests, which searches what was said, and show what it finds by its id. Otherwise say where you have looked`,
    );
  }
  return { thing: toThing(best), others: others.slice(0, MAX_OTHERS).map(toThing) };
}

/** What the model hears of it */
export function describeShown({ thing, others, opens }: Shown): string {
  const describe = ({ link, kind, title, by, at }: ShownThing) =>
    [link, kind, oneLine(title), by, at && localDay(new Date(at))].filter(Boolean).join(" | ");
  return [
    opens ? "It is open beside the conversation:" : "The user sees a card that opens it:",
    describe(thing),
    ...(others.length > 0
      ? ["They can go from there to these. If they rather mean one of them, show its link:", ...others.map(describe)]
      : []),
    "Say in a sentence what it is. They see it, so don't repeat what it holds",
  ].join("\n");
}

async function listAll({ chats, projects, outside, filesOf, sentTo, tasks, experts }: ShowingSources): Promise<Candidate[]> {
  const names = new Map(projects.map(({ id, name }) => [id, name]));
  const known = experts.list();
  const nameOfExpert = (id: string | null | undefined) => known.find((expert) => expert.id === id)?.name ?? "";
  const projectName = (id: string | null | undefined) => (id && names.get(id)) || "";

  const begun = chats.map(({ id, title, updatedAt, project, request }): Candidate => ({
    ...{ id, title, link: chatLink(id), at: updatedAt },
    kind: request ? "request" : "talk",
    by: request?.expert ?? undefined,
    text: [request?.conclusion, nameOfExpert(request?.expert), projectName(project)].join("\n"),
  }));
  const places = [...projects, ...(outside === null ? [] : [{ id: OUTSIDE, name: "", directory: outside }])];
  const files = places.flatMap(({ id, name, directory }) =>
    filesOf(id).map(async ({ file, title, updatedAt, expert }): Promise<Candidate> => ({
      ...{ link: projectLink(id, "files", file), kind: "file", title, at: updatedAt },
      by: expert ?? undefined,
      text: [file, name, nameOfExpert(expert), await textOf(join(directory, file))].join("\n"),
    })),
  );
  const sent = projects.flatMap(({ id, name }) =>
    sentTo(id).map(({ file, attachedAt }): Candidate => ({
      ...{ link: projectLink(id, "files", file), kind: "file", title: nameOf(file), at: attachedAt },
      text: name,
    })),
  );
  const wanted = tasks.map(({ id, title, asker, source, project, createdAt, doneAt }): Candidate => ({
    ...{ id, title, link: tasksLink(doneAt ? "finished" : "list", id), kind: "task", at: doneAt ?? createdAt },
    text: [asker, source, projectName(project)].join("\n"),
  }));
  const notes = await Promise.all(
    known
      .filter(({ problem }) => !problem)
      .map(async ({ id, name }) => {
        const { directory } = experts.get(id);
        const known = (await listNotes(experts, id)).map(async ({ file, title, updatedAt }): Promise<Candidate> => ({
          ...{ link: expertLink(id, "knowledge", file), kind: "note", title, by: id, at: updatedAt },
          text: [file, name, await textOf(join(directory, file))].join("\n"),
        }));
        return Promise.all(known);
      }),
  );
  return [...begun, ...(await Promise.all(files)), ...sent, ...wanted, ...notes.flat()];
}

/**
 * The best first, and only those that come near it. A word counts the more, the fewer things have it.
 * Of what fits as well, the newest day comes first.
 */
function rank(all: Candidate[], query: string): Candidate[] {
  const known = all.map((one) => ({ one, name: normalize(one.title), text: normalize(one.text) }));
  const words = searchedWords(query, (word) => known.some(({ name, text }) => name.includes(word) || text.includes(word)));
  const telling = words.filter((word) => !saysLittle(word));
  const weights = new Map(
    words.map((word) => {
      const count = known.filter(({ name, text }) => name.includes(word) || text.includes(word)).length;
      const isMinor = telling.length > 0 && !telling.includes(word);
      return [word, Math.log(1 + all.length / Math.max(count, 1)) * (isMinor ? MINOR : 1)];
    }),
  );
  const scored = known.map(({ one, name, text }) => {
    // The name of a conversation with tsukibito is only how it began.
    const inName = one.kind === "talk" ? 1 : IN_NAME;
    const found = words.filter((word) => name.includes(word) || text.includes(word));
    const parts = found.map((word) => weights.get(word)! * (name.includes(word) ? inName : 1));
    const fits = telling.length === 0 || found.some((word) => telling.includes(word));
    return { one, score: fits ? parts.reduce((sum, part) => sum + part, 0) : 0 };
  });
  const best = Math.max(0, ...scored.map(({ score }) => score));
  const dayOf = ({ at }: Candidate) => (at ? localDay(new Date(at)) : "");
  return scored
    .filter(({ score }) => score > 0 && score >= best * NEAR)
    .sort(
      (a, b) =>
        b.score - a.score ||
        dayOf(b.one).localeCompare(dayOf(a.one)) ||
        KINDS.indexOf(a.one.kind) - KINDS.indexOf(b.one.kind) ||
        (b.one.at ?? "").localeCompare(a.one.at ?? ""),
    )
    .map(({ one }) => one);
}

/** The words of a search as they are found. If nothing has one of them as it is, its parts are searched. */
function searchedWords(query: string, isKnown: (word: string) => boolean): string[] {
  const words = wordsOf(query).map(simplify);
  return [...new Set(words.flatMap((word) => (isKnown(word) ? word : split(word).map(simplify))))];
}

const toThing = ({ link, kind, title, by, at }: Candidate): ShownThing => ({ link, kind, title, by, at });

/** What a file holds, if it is a text that isn't too long */
async function textOf(path: string): Promise<string> {
  try {
    return (await stat(path)).size > MAX_SEARCHED ? "" : (decodeText(await readFile(path)) ?? "");
  } catch {
    // It was deleted a moment ago.
    return "";
  }
}

/** Reads a link of the model. Throws if it leads nowhere. */
function readLink(link: string): Place {
  try {
    const place = readPlace(link);
    if (isShowable(place)) return place;
  } catch {
    // Such as one with a % in it that says nothing
  }
  throw new Error(`Nothing was opened. "${link}" is no page to show`);
}

/** Models write the path of a file as it is, but in an address its / is another character. */
function linkTo(place: Place, link: string): string {
  if (place.kind === "chat") return link;
  if (place.kind === "results") return place.file ? resultLink(place.file) : resultsLink;
  if (place.kind !== "project" && place.kind !== "expert") return link;
  const file = link.split("/").slice(3).map(decodeURIComponent).join("/");
  if (place.kind === "project") return projectLink(place.id, place.view, file || undefined);
  return expertLink(place.id, place.tab, file || undefined);
}

/** Throws if a page is about something that isn't there. */
function checkPlace(place: Place, { projects, experts, tasks }: ShowingSources): void {
  const has = (all: readonly { id: string }[], id: string) => all.some((one) => one.id === id);
  const missing =
    place.kind === "chat" ? "conversation"
    : place.kind === "project" && !has(projects, place.id) ? "project"
    : place.kind === "expert" && !has(experts.list(), place.id) ? "expert"
    // Those that are there have been found already.
    : place.kind === "results" && place.file ? "result"
    : place.kind === "tasks" && place.task && !has(tasks, place.task) ? "task"
    : null;
  if (missing) throw new Error(`Nothing was opened. There is no such ${missing}. Give words from its name instead of a link`);
}
