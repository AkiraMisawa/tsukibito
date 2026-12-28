import { parseSync } from "vite";

const HUNK = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm;

/** The part of the syntax tree that matters here */
type Node = {
  type: string;
  start: number;
  end: number;
  name?: string;
  id?: Node;
  declarations?: { id: Node }[];
  expression?: Node;
  callee?: Node;
  object?: Node;
  arguments?: Node[];
  value?: unknown;
  quasis?: { value: { cooked: string } }[];
};

/** The lines of the new version that differ, from a diff without context */
export function changedLines(diff: string): number[] {
  return [...diff.matchAll(HUNK)].flatMap(([, start, length = "1"]) => {
    // Where lines are only gone, the diff names the one before.
    return Array.from({ length: Math.max(1, Number(length)) }, (_, index) => Number(start) + index);
  });
}

/**
 * Finds the tests in a file that a change of these lines affects. Returns patterns of their names,
 * because Vitest would run tests that are skipped on this system if it was given their lines.
 */
export function affectedTests(source: string, changed: number[]): string[] {
  const lineOf = (index: number) => source.slice(0, index).split("\n").length;
  const program = parseSync("file.test.ts", source).program as unknown as { body: Node[] };
  const parts = program.body
    .filter(({ type }) => type !== "ImportDeclaration")
    .map((node) => ({
      node,
      text: source.slice(node.start, node.end),
      names: [node.id, ...(node.declarations ?? []).map(({ id }) => id)].flatMap(namesIn),
      pattern: patternOf(node),
    }));

  const affected = new Set(
    parts.filter(({ node }) => changed.some((line) => line >= lineOf(node.start) && line <= lineOf(node.end))),
  );
  // This also comes to those that it adds.
  for (const { names } of affected) {
    for (const name of names) {
      const use = new RegExp(`(?<![\\w$])${name.replaceAll("$", "\\$")}(?![\\w$])`);
      for (const part of parts) if (use.test(part.text)) affected.add(part);
    }
  }
  // What has neither a name nor a test runs around every test, such as beforeEach.
  const isForAll = [...affected].some(({ names, pattern }) => names.length === 0 && pattern === null);
  return parts.flatMap((part) => (part.pattern !== null && (isForAll || affected.has(part)) ? part.pattern : []));
}

/** Matches the full name of a test, or of every test in a group. null for anything else */
function patternOf({ expression }: Node): string | null {
  let root = expression?.callee;
  while (root?.callee ?? root?.object) root = root!.callee ?? root!.object;
  if (root?.name !== "test" && root?.name !== "describe") return null;
  const title = expression!.arguments![0]!;
  // What stands in the place of the gaps is known only when the tests run.
  const parts =
    typeof title.value === "string"
      ? title.value.split(/%\w|\$[\w.]+/)
      : (title.quasis?.map(({ value }) => value.cooked) ?? ["", ""]);
  const text = parts.map((part) => part.replaceAll(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join(".*");
  return `(^| )${text}${root.name === "test" ? "$" : " "}`;
}

/** Every name in the left side of a declaration */
function namesIn(node: unknown): string[] {
  if (typeof node !== "object" || node === null) return [];
  if ("type" in node && node.type === "Identifier") return [(node as Node).name!];
  return Object.values(node).flatMap(namesIn);
}
