/** One line of a difference, as `FileChange.content` has them */
export type PatchLine = {
  /** "@" begins a part of the file, and "" is a remark of Git, such as about a new file */
  mark: "+" | "-" | " " | "@" | "";
  /** Without the mark */
  text: string;
  /** Its number in the file before. null if it wasn't there */
  old: number | null;
  /** Its number in the file now. null if it isn't there any more */
  new: number | null;
};

/** Gives the lines of a difference their numbers. */
export function readPatch(content: string): PatchLine[] {
  let before = 0;
  let now = 0;
  return content.split("\n").map((line) => {
    const [, first, second] = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line) ?? [];
    if (first !== undefined) {
      before = Number(first);
      now = Number(second);
      return { mark: "@", text: line, old: null, new: null };
    }
    const mark = line[0];
    const inPart = before > 0 || now > 0;
    if (!inPart || (mark !== "+" && mark !== "-" && mark !== " ")) {
      return { mark: "", text: line, old: null, new: null };
    }
    return {
      mark,
      text: line.slice(1),
      old: mark === "+" ? null : before++,
      new: mark === "-" ? null : now++,
    };
  });
}
