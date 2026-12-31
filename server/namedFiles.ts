import { readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { canBeFile, splitLines, type FileBeside, type NamedFile, type NamedFiles } from "../shared/namedFiles.ts";
import { nameOf, OUTSIDE } from "../shared/projects.ts";
import type { Agent } from "./agent.ts";
import { binaryType, PDF, type Attachment } from "./attachments.ts";
import { UserError } from "./errors.ts";
import { decodeText, expandHome } from "./files.ts";
import { noteAt } from "./notes.ts";
import type { Outside } from "./outside.ts";
import { routeBetween, routeInside } from "./permissions.ts";

/** Of a text. Nobody reads more on the screen */
const MAX_SHOWN_CHARACTERS = 200_000;

/** The same as what the screen gets, with what is behind a file that has no other place in the app */
type Found =
  | Exclude<NamedFile, { kind: "beside" }>
  | ({ kind: "beside"; from: Attachment | string } & Pick<FileBeside, "inCopy" | "lines">);

/** Finds what the app can show among what a conversation names. It shows nothing that it wouldn't show elsewhere. */
export async function findNamed(agent: Agent, outside: Outside, chatId: string, names: string[]): Promise<NamedFiles> {
  const find = finder(agent, outside, chatId);
  const found = await Promise.all(names.map(async (name) => [name, await find(name)] as const));
  return Object.fromEntries(
    found.flatMap(([name, file]) => (file ? [[name, file.kind === "beside" ? { kind: "beside" } : file]] : [])),
  );
}

/** Reads one that stands beside the conversation, up to a size. Throws if it isn't there any more. */
export async function openNamed(agent: Agent, outside: Outside, chatId: string, name: string, most?: number) {
  const found = await finder(agent, outside, chatId)(name);
  if (found?.kind !== "beside") throw new UserError("note-not-found", name, 404);
  const { kind, from, ...about } = found;
  if (typeof from === "string") return { ...about, ...(await outside.read(from, most)) };
  const path = agent.attachments.pathOf(from);
  const { size, mtime } = statSync(path);
  return { ...about, name: from.name, size, modifiedAt: from.attachedAt ?? mtime.toISOString(), bytes: readFileSync(path) };
}

export type Opened = Awaited<ReturnType<typeof openNamed>>;

/** What the screen shows of it */
export function show({ bytes, ...facts }: Opened): FileBeside {
  const type = bytes && binaryType(bytes);
  // Some PDFs consist of letters only.
  const all = bytes && !type ? decodeText(bytes) : null;
  const text = all && all.slice(0, MAX_SHOWN_CHARACTERS);
  return { ...facts, isImage: !!type && type !== PDF, text, cut: text !== all };
}

function finder(agent: Agent, outside: Outside, chatId: string) {
  const { attachments, experts, projects, requests } = agent;
  const project = projects.of(chatId);
  /** Where its results are kept */
  const place = project ?? OUTSIDE;
  const directory = project === undefined ? projects.outside : projects.get(project).directory;
  const files = projects.files(place);
  const attached = attachments.of(chatId);
  const sent = project === undefined ? [] : agent.sentTo(project);
  const own = project === undefined ? [] : attachments.among([chatId]);
  const by = requests.get(chatId)?.expert;
  // The expert can be gone.
  const isThere = experts.list().some(({ id, problem }) => id === by && !problem);
  const expert = isThere ? experts.get(by!) : undefined;
  /** Where the user has given something to read, to the project or to the expert */
  const given = project === undefined ? [] : projects.given(project).map(({ path }) => path);
  const folders = [...given, ...(expert?.folders ?? []).flatMap(({ path }) => path ?? [])];
  const copies = agent.copiesNear(chatId);

  function findKept(name: string, path: string | null): Found | null {
    const inProject = (file: string): Found => ({ kind: "project", project: place, file });
    const same = sent.find(({ file }) => file === name) ?? own.find(({ file }) => nameOf(file) === name);
    if (same) return inProject(same.file);
    const upload = attached.find((file) => file.name === name || attachments.pathOf(file) === path);
    if (upload) {
      const shared = own.find(({ file }) => nameOf(file) === upload.name);
      return shared ? inProject(shared.file) : { kind: "beside", from: upload };
    }
    const route = path === null ? name.replaceAll("\\", "/").replace(/^\.\//, "") : toRoute(directory, path);
    if (files.some(({ file }) => file === route)) return inProject(route!);
    const note = expert && noteAt(expert.directory, path ?? name);
    if (note && statSync(join(expert.directory, note), { throwIfNoEntry: false })?.isFile()) {
      return { kind: "note", expert: expert.id, file: note };
    }
    for (const copy of copies) {
      const inCopy = (path === null ? placesIn(copy, name) : [path]).find((path) => isCode(path, copy));
      if (inCopy) return { kind: "beside", from: inCopy, inCopy: toRoute(dirname(copy), inCopy) };
    }
    const alike = files.filter(({ file }) => nameOf(file) === name);
    return alike.length === 1 ? inProject(alike[0]!.file) : null;
  }

  /** `path` is complete. */
  async function findGiven(path: string): Promise<Found | null> {
    const isFor = (folders: string[]) => folders.some((folder) => routeBetween(folder, path) !== null);
    if (!isFor(folders)) return null;
    const kind = await outside.kindOf(path);
    if (kind && isFor(given)) return { kind: "given", project: project!, path };
    return kind === "file" ? { kind: "beside", from: path } : null;
  }

  async function find(wanted: string): Promise<Found | null> {
    const name = toPath(wanted);
    if (!canBeFile(name)) return null;
    const path = isAbsolute(name) ? resolve(name) : null;
    const kept = findKept(name, path);
    if (kept) return kept;
    if (path !== null) return findGiven(path);
    const paths = folders.flatMap((folder) => placesIn(folder, name));
    return (await Promise.all(paths.map(findGiven))).find(Boolean) ?? null;
  }

  return async (wanted: string): Promise<Found | null> => {
    const found = await find(wanted);
    const split = found ? null : splitLines(wanted);
    const file = split && (await find(split.name));
    return file?.kind === "beside" ? { ...file, lines: split!.lines } : (found ?? file);
  };
}

/** The name can begin with that of the folder, or be that of a file that was given in place of one. */
const placesIn = (folder: string, name: string) => [join(folder, name), join(dirname(folder), name)];

/** An expert can write anything into a copy, also links to other files. */
function isCode(path: string, copy: string): boolean {
  const route = routeInside(path, copy);
  if (route === null || route.toLowerCase().split(/[\\/]/).includes(".git")) return false;
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function toPath(name: string): string {
  if (!/^file:/i.test(name)) return expandHome(name);
  try {
    return fileURLToPath(name);
  } catch {
    // Such as one with the name of another computer
    return "";
  }
}

const toRoute = (directory: string, path: string) => routeBetween(directory, path)?.replaceAll("\\", "/");
