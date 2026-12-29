import type { ProjectFile } from "../shared/projects.ts";

const KINDS = ["memory", "files"] as const;
const MAX_TITLE_LENGTH = 100;

/** Lists all, or the newest of each kind, so that many files don't hide what is in the memory. */
export function fileLines(files: ProjectFile[], most: Partial<Record<ProjectFile["kind"], number>> = {}): string[] {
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
export type ProjectChanges = {
  changed: ProjectFile[];
  deleted: string[];
  /** What the user has pinned since */
  pinned: string[];
};

/**
 * What an open conversation knows about the files of its project. Its instructions hold the list from
 * when it was opened. Changing them would send the whole conversation again at the full price.
 */
export class ProjectNews {
  /** The files by name, as far as the model knows */
  #known: Known;
  /** The same for when it has the message that is on its way */
  #next: Known;

  constructor(files: ProjectFile[]) {
    this.#known = byName(files);
    this.#next = this.#known;
  }

  /** What goes into the next message. `files` are those that there are now. */
  tell(files: ProjectFile[]): ProjectChanges {
    this.#next = byName(files);
    return {
      changed: files.filter(({ file, updatedAt }) => this.#known.get(file)?.updatedAt !== updatedAt),
      deleted: [...this.#known.keys()].filter((file) => !this.#next.has(file)),
      pinned: files.flatMap(({ file, pinned }) => (pinned && !this.#known.get(file)?.pinned ? file : [])),
    };
  }

  /** Called when the model has the message. */
  told(): void {
    this.#known = this.#next;
  }

  /** What a conversation has saved or deleted itself is no news to it. */
  knows(file: string, files: ProjectFile[]): void {
    const now = files.find((each) => each.file === file);
    for (const known of [this.#known, this.#next]) {
      if (now) known.set(file, now);
      else known.delete(file);
    }
  }
}

type Known = Map<string, Pick<ProjectFile, "updatedAt" | "pinned">>;

const byName = (files: ProjectFile[]): Known => new Map(files.map((each) => [each.file, each]));
