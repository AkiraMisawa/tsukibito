/** What has got a command past the sandbox, so that the next expert needn't find it again */
export type Way =
  /** The app opened the folder of a program. */
  | { kind: "program"; program: string }
  /** The same thing was done with another command. */
  | { kind: "instead"; command: string; instead: string }
  /** The command ran outside of the sandbox. */
  | { kind: "outside"; command: string }
  /** The commands got a folder or file to read, or a site. */
  | { kind: "folder" | "site"; command: string; target: string };

/** A way that helped with a repository on this computer */
export type Solution = Way & {
  id: string;
  /** The place of the repository */
  repository: string;
  /** Which model has found it. A small one may have found only a makeshift */
  model?: string;
  since: string;
  /** When it last helped */
  last: string;
  uses: number;
};
