import type { ProjectFile } from "../shared/projects.ts";

const KINDS = ["memory", "files"] as const;
const MAX_TITLE_LENGTH = 100;

/** Lists the newest of each kind, so that many files don't hide what is in the memory. */
export function fileLines(files: ProjectFile[], most: Record<ProjectFile["kind"], number>): string[] {
  return KINDS.flatMap((kind) => {
    const all = files.filter((file) => file.kind === kind);
    const lines = all
      .slice(0, most[kind])
      .map(({ file, title }) =>
        kind === "memory" ? `- ${file}: ${title.slice(0, MAX_TITLE_LENGTH)}` : `- ${file}`,
      );
    const more = all.length - lines.length;
    return more > 0 ? [...lines, `- and ${more} older ones in ${kind}/`] : lines;
  });
}

/** What others have done in a project since a conversation has heard of it */
export type ProjectChanges = { changed: ProjectFile[]; deleted: string[] };

/**
 * What an open conversation knows about the files of its project. Its instructions hold the list from
 * when it was opened. Changing them would send the whole conversation again at the full price.
 */
export class ProjectNews {
  /** When each file was changed, as far as the model knows */
  #known: Map<string, string>;
  /** The same for when it has the message that is on its way */
  #next: Map<string, string>;

  constructor(files: ProjectFile[]) {
    this.#known = timesOf(files);
    this.#next = this.#known;
  }

  /** What goes into the next message. `files` are those that there are now. */
  tell(files: ProjectFile[]): ProjectChanges {
    this.#next = timesOf(files);
    return {
      changed: files.filter(({ file, updatedAt }) => this.#known.get(file) !== updatedAt),
      deleted: [...this.#known.keys()].filter((file) => !this.#next.has(file)),
    };
  }

  /** Called when the model has the message. */
  told(): void {
    this.#known = this.#next;
  }

  /** What a conversation has saved or deleted itself is no news to it. */
  knows(file: string, files: ProjectFile[]): void {
    const time = timesOf(files).get(file);
    for (const times of [this.#known, this.#next]) {
      if (time === undefined) times.delete(file);
      else times.set(file, time);
    }
  }
}

function timesOf(files: ProjectFile[]): Map<string, string> {
  return new Map(files.map(({ file, updatedAt }) => [file, updatedAt]));
}
