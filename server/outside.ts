import { readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute } from "node:path";
import type { AddedFile, Given, GivenView, Origin, OriginState, Outside as Seen } from "../shared/projects.ts";
import { UserError } from "./errors.ts";
import { decodeText } from "./files.ts";
import { Folders, type Look } from "./folders.ts";
import { routeBetween } from "./permissions.ts";
import type { Projects } from "./projects.ts";
import { isSecretFile } from "./secretText.ts";

/** How long the screen waits. What comes later is there for the next look */
const PATIENCE_MS = 3000;
/** How long a path that didn't answer is left alone */
const REST_MS = 60_000;
/** Of a file that is shown. The screen shows less of it anyway */
const MAX_SHOWN_BYTES = 5 * 1024 * 1024;
const MAX_SHOWN_CHARACTERS = 200_000;
/** Of a copy. A larger file is better used where it is */
export const MAX_COPY_BYTES = 100 * 1024 * 1024;

type ReadFile = { name: string; size: number; modifiedAt: string; bytes: Buffer | null };

/** Looks at what the user has outside of the app. A folder that doesn't answer holds up nothing else. */
export class Outside {
  readonly #folders = new Folders();
  /** By path, so that nobody asks the same twice at once. undefined stands for no answer */
  readonly #looking = new Map<string, Promise<Look | null | undefined>>();

  /** What a project uses in place, and which of its files are older than their originals */
  async see(projects: Projects, id: string): Promise<Seen> {
    const given = projects.given(id).map(async (one): Promise<Given> => {
      return { ...one, kind: (await this.#look(one.path))?.kind ?? null };
    });
    const changed = projects.files(id).map(async ({ file, origins = [] }) => {
      const states = await Promise.all(origins.map((origin) => this.stateOf(origin)));
      return states.some(({ now, modifiedAt }) => now && now !== modifiedAt) ? file : [];
    });
    return { given: await Promise.all(given), changed: (await Promise.all(changed)).flat() };
  }

  /** Finds out whether a file has changed since something was taken from it. */
  async stateOf(origin: Origin): Promise<OriginState> {
    const found = isAbsolute(origin.path) ? await this.#look(origin.path) : null;
    if (found === undefined) return { ...origin, now: undefined };
    return { ...origin, now: found?.kind === "file" ? found.modifiedAt : null };
  }

  /**
   * What is in one of the folders or files that a project uses in place, or somewhere below. `place` is
   * as the project names it, or a complete path.
   */
  async open(projects: Projects, id: string, place: string): Promise<GivenView> {
    const given = projects.given(id);
    const path = given.find(({ entry }) => entry === place)?.path ?? place;
    const isGiven = given.some((one) => routeBetween(one.path, path) !== null);
    const found = isGiven ? await this.#folders.look(path, true) : null;
    if (!found) throw new UserError("origin-missing", place, 404);
    const parent = given.some((one) => one.path === path) ? null : dirname(path);
    if (found.kind === "folder") return { path, parent, ...found };
    const text = found.size > MAX_SHOWN_BYTES ? null : decodeText(await readFile(path));
    const shown = text && text.slice(0, MAX_SHOWN_CHARACTERS);
    return { path, parent, ...found, text: shown, cut: shown !== text };
  }

  /** What is at a path. null also if that doesn't answer */
  async kindOf(path: string): Promise<Look["kind"] | null> {
    return (await this.#look(path))?.kind ?? null;
  }

  /** Reads a file. `bytes` is null for a larger one. Without `most`, that is one too large to be shown. */
  async read(path: string, most = MAX_SHOWN_BYTES): Promise<ReadFile> {
    const found = await this.#folders.look(path);
    if (found?.kind !== "file") throw new UserError("origin-missing", path, 404);
    const { size, modifiedAt } = found;
    return { name: basename(path), size, modifiedAt, bytes: size > most ? null : await readFile(path) };
  }

  /** Adds a copy of a file to a project. Throws for a folder. */
  async copy(projects: Projects, id: string, path: string): Promise<AddedFile> {
    refuseSecret(path);
    const found = isAbsolute(path) ? await this.#folders.look(path) : null;
    if (found?.kind !== "file") throw new UserError("origin-missing", path, 404);
    if (found.size > MAX_COPY_BYTES) throw new UserError("copy-too-large", path, 413);
    const origin = { path, modifiedAt: found.modifiedAt };
    return projects.addCopy(id, { name: basename(path), content: { bytes: await readFile(path) }, origin });
  }

  stop(): void {
    this.#folders.stop();
  }

  #look(path: string): Promise<Look | null | undefined> {
    let looking = this.#looking.get(path);
    if (!looking) {
      looking = this.#folders.look(path).then(
        (found) => {
          this.#looking.delete(path);
          return found;
        },
        () => {
          // Each question without an answer keeps a thread of the process busy.
          setTimeout(() => this.#looking.delete(path), REST_MS).unref();
          return undefined;
        },
      );
      this.#looking.set(path, looking);
    }
    const impatient = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), PATIENCE_MS).unref());
    return Promise.race([looking, impatient]);
  }
}

/** Whoever works on a project can read what is kept in it. */
export function refuseSecret(path: string): void {
  if (isSecretFile(path)) throw new UserError("origin-secret", path);
}
