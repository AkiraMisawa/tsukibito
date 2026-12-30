import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { CommandRun } from "./engine.ts";
import { isInside } from "./permissions.ts";
import type { HomeFolder } from "./homeFolder.ts";
import type { View } from "./ownSandbox.ts";
import { programFolders, searchPath, SHARED_PLACES, without, withoutLinks } from "./sandbox.ts";
import { tryProgram } from "./trial.ts";

/** Programs, by the files that show the need for them */
export const USUAL_FOR: [RegExp, string[]][] = [
  [/^package\.json$/, ["node", "npm"]],
  [/^pnpm-lock\.yaml$/, ["pnpm"]],
  [/^yarn\.lock$/, ["yarn"]],
  [/^bun\.lockb?$/, ["bun"]],
  [/^(pyproject\.toml|setup\.py|requirements.*\.txt)$/, ["python3", "pip3"]],
  [/^uv\.lock$/, ["uv"]],
  [/^poetry\.lock$/, ["poetry"]],
  [/^go\.mod$/, ["go"]],
  [/^Cargo\.toml$/, ["cargo", "rustc"]],
  [/\.(csproj|fsproj|sln|slnx)$|^global\.json$/, ["dotnet"]],
  [/^pom\.xml$/, ["java", "mvn"]],
  [/^build\.gradle(\.kts)?$/, ["java", "gradle"]],
  [/^Gemfile$/, ["ruby", "bundle"]],
  [/^(GNUm|m|M)akefile$/, ["make"]],
  [/^CMakeLists\.txt$/, ["cmake"]],
];
/** Those that everybody knows, so that their names tell nothing about the user */
export const USUAL_PROGRAMS = [...USUAL_FOR.flatMap(([, names]) => names), "npx", "pytest", "git"];
/** What makes a program load what it needs. Python would show its version without its library. */
const ARGUMENTS: Record<string, string[]> = { python3: ["-c", "pass"], go: ["version"], java: ["-version"] };
const USUAL_ARGUMENTS = ["--version"];
/** One thing that is hidden can hide the next. */
const MOST_ROUNDS = 6;
/** How a shell says that it couldn't start a program */
const NOT_STARTED = [126, 127];
const WORDS = /[\w.+@-]+/g;
const LOOKS_BLOCKED = /not found|no such file|cannot find|can't open|not permitted|permission denied|ENOENT|EPERM|EACCES/i;
/** Characters at the end of an output, where the reason stands */
const REASON_LENGTH = 10_000;
/** The programs of the system need nothing in the home folder. */
const SYSTEM = ["/bin", "/usr/bin", "/sbin", "/usr/sbin"];

/** Folders in which an installation keeps its parts */
const PARTS = ["bin", "sbin", "lib", "lib64", "libexec"];

/** What programs need to be open, which of them these are, and what those say that still don't start */
type Needs = { folders: string[]; programs: string[]; problems: string[] };

/** A command that failed. `exitCode` is null if all that is known is that the sandbox has stopped it. */
export type Failed = Pick<CommandRun, "command" | "output"> & { exitCode: number | null };

const NOTHING: Needs = { folders: [], programs: [], problems: [] };

/**
 * Finds what the programs of the user need in the folders that the sandbox hides. Many are in the
 * home folder, spread over several places: the one on the PATH only leads to the others.
 */
export class Programs {
  readonly #home = withoutLinks(homedir());
  /** The folder of the app */
  readonly #app: string;
  /** What the settings say */
  readonly #settings: HomeFolder;
  readonly #folders = new Set<string>();
  /** What programs need that have started before, by the files that they lead to */
  readonly #known = new Map<string, Needs>();

  constructor(app: string, settings: HomeFolder) {
    this.#app = withoutLinks(app);
    this.#settings = settings;
  }

  /** All that was found since the app started */
  get folders(): string[] {
    return [...this.#folders];
  }

  /** Tries the programs that are usual for the files in a repository, and `others` that it needed before. */
  async forRepository(directory: string, others: string[]): Promise<Needs> {
    const names = readdirSync(directory).flatMap((file) =>
      USUAL_FOR.flatMap(([sign, programs]) => (sign.test(file) ? programs : [])),
    );
    return this.#tryAll([...names, ...others]);
  }

  /** Tries the programs of a command that failed. Its output could be made up, so it only names them. */
  async forCommand({ command, output, exitCode }: Failed): Promise<Needs> {
    const reasons = output.slice(-REASON_LENGTH).split("\n").filter((line) => LOOKS_BLOCKED.test(line));
    if (reasons.length === 0 && exitCode !== null && !NOT_STARTED.includes(exitCode)) return NOTHING;
    return this.#tryAll([command, ...reasons].join("\n").match(WORDS) ?? []);
  }

  async #tryAll(names: string[]): Promise<Needs> {
    // No sandbox there hides programs, as far as is known.
    if (process.platform === "win32") return NOTHING;
    const all = await Promise.all([...new Set(names)].map((name) => this.#try(name)));
    const folders = [...new Set(all.flatMap((one) => one.folders))];
    for (const folder of folders) this.#folders.add(folder);
    return { folders, programs: all.flatMap((one) => one.programs), problems: all.flatMap((one) => one.problems) };
  }

  async #try(name: string): Promise<Needs> {
    const path = findProgram(name);
    if (path === null) return NOTHING;
    const files = filesOf(path);
    if (SYSTEM.includes(dirname(path)) && !files.some((file) => this.#isHidden(file))) return NOTHING;
    const known = this.#known.get(files.join("\n"));
    if (known) return known;

    const folders = this.#foldersOf(files);
    for (let round = 0; round < MOST_ROUNDS; round++) {
      const { hidden, open: named, closed } = this.#settings;
      const open = [...this.#open(programFolders()), ...folders];
      const start = (view: View) => tryProgram(path, ARGUMENTS[name] ?? USUAL_ARGUMENTS, view);
      // The review agent sees no more than this, whatever the settings open.
      const trial = await start({ hidden: [this.#home, this.#app, ...closed], open });
      const lines = trial?.output.split("\n") ?? [];
      const missing = lines.flatMap((line) => this.#pathsIn(line));
      const more = this.#foldersOf([...missing, ...lines.flatMap(programsIn)])
        .filter((folder) => !open.some((one) => isInside(folder, one)));
      if (!trial || trial.code === 0) break;
      if (missing.length === 0 && more.length === 0 && !NOT_STARTED.includes(trial.code)) break;
      if (more.length === 0) {
        const again = await start({ hidden: [...hidden, ...closed], open: [...open, ...named] });
        if (again?.code === 0) break;
        const reason = lines.find((line) => LOOKS_BLOCKED.test(line)) ?? lines[0];
        return { folders, programs: [], problems: [`${name}: ${reason}`] };
      }
      folders.push(...more);
    }
    const needs = { folders, programs: folders.length > 0 ? [name] : [], problems: [] };
    this.#known.set(files.join("\n"), needs);
    return needs;
  }

  /** The folders of programs that these hidden files belong to */
  #foldersOf(files: string[]): string[] {
    const folders = files.filter((file) => this.#isHidden(file)).flatMap((file) => ownFolder(file, this.#home) ?? []);
    // Commands see the folders of the PATH anyway.
    return this.#open([...new Set(folders)].filter((folder) => !searchPath().includes(folder)));
  }

  #open(folders: string[]): string[] {
    return folders.flatMap((folder) => without(this.#settings.closed, folder));
  }

  /** What is in the home folder of the user, but not in that of the app */
  #isHidden(path: string): boolean {
    return path !== this.#home && isInside(path, this.#home) && !isInside(path, this.#app);
  }

  /** The files and folders of the home folder that a line names. Their names can have spaces. */
  #pathsIn(line: string): string[] {
    const start = `${this.#home}${sep}`;
    return line.split(start).slice(1).flatMap((_, index, parts) => {
      const rest = start + parts.slice(index).join(start);
      const ends = [...rest.matchAll(/[\s'"`:,;()[\]<>]|\.(?=\s|$)|$/g)].map((end) => end.index).reverse();
      const path = ends.map((end) => rest.slice(0, end)).find((one) => one !== start && existsSync(one));
      return path === undefined ? [] : realPlace(path);
    });
  }
}

/** The program that a command would start by this name */
function findProgram(name: string): string | null {
  return searchPath().map((folder) => join(folder, name)).find(isProgram) ?? null;
}

function isProgram(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The files of the programs that a line names which says that something is missing */
export function programsIn(line: string): string[] {
  if (!LOOKS_BLOCKED.test(line)) return [];
  return (line.match(WORDS) ?? []).flatMap((name) => {
    const path = findProgram(name);
    return path === null ? [] : filesOf(path);
  });
}

/** Every file that starting a program leads to: through links, and by the first line of a script */
function filesOf(path: string): string[] {
  const files: string[] = [];
  for (let next: string | null = path; next !== null && !files.includes(next); ) {
    if (!existsSync(next)) break;
    const file: string = realPlace(next);
    files.push(file);
    next = linkOf(file) ?? interpreterOf(file);
  }
  return files;
}

/** Where a file is without the links on the way to it. It can be one itself. */
function realPlace(file: string): string {
  return join(withoutLinks(dirname(file)), basename(file));
}

function linkOf(file: string): string | null {
  try {
    return resolve(dirname(file), readlinkSync(file));
  } catch {
    return null; // It isn't a link.
  }
}

function interpreterOf(file: string): string | null {
  if (!isProgram(file)) return null;
  const [, line] = /^#!\s*(.+)/.exec(beginningOf(file)) ?? [];
  const [program, ...rest] = line?.trim().split(/\s+/) ?? [];
  if (!program || basename(program) !== "env") return program ?? null;
  const name = rest.find((word) => !word.startsWith("-") && !word.includes("="));
  return name ? findProgram(name) : null;
}

/** Enough for the first line. A program can be large. */
function beginningOf(file: string): string {
  const opened = openSync(file, "r");
  try {
    const bytes = Buffer.alloc(500);
    return bytes.toString("latin1", 0, readSync(opened, bytes));
  } finally {
    closeSync(opened);
  }
}

/**
 * The folder that a file of a program was installed in, or only the file if that isn't clear. Null
 * for what doesn't look like a part of a program, such as settings.
 */
export function ownFolder(file: string, home: string): string | null {
  const parts = relative(home, file).split(sep);
  const upTo = (count: number) => join(home, ...parts.slice(0, count));

  const packages = parts.lastIndexOf("node_modules") + 1;
  if (packages > 0 && packages < parts.length) return upTo(packages + (parts[packages]!.startsWith("@") ? 2 : 1));
  const app = parts.findIndex((part) => part.endsWith(".app")) + 1;
  if (app > 0) return upTo(app);

  const part = parts.findLastIndex((name) => PARTS.includes(name));
  if (part >= 0) {
    const isShared = [part, part - 1].some((count) => SHARED_PLACES.includes(parts.slice(0, Math.max(count, 0)).join(sep)));
    // A repository of the user can have such folders, too.
    if (isShared) return upTo(part + 1);
    if (!existsSync(join(upTo(part), ".git"))) return upTo(part);
  }
  return isProgram(file) || /\.([cm]?js|py|rb|sh|jar|so|dylib)$/.test(file) ? file : null;
}
