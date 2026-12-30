import { toTable, type Table } from "./table.ts";

// Tables in what a command has written: those of Markdown, and those that tools draw with lines, such
// as psql, mysql, Python's tabulate and console.table. Anything else stays text: with commas or spaces
// between the values, nobody knows whether it is a table, and which line has the headers.

/** What stands between two cells. In Markdown, a cell has it with a backslash. */
const BAR = /(?<!\\)[|\u2502\u2503\u2551]/;
/** The lines of a table without any text */
const RULE = /^[\s:|+\-=\u2500-\u257f]+$/;
const DASH = /[-=\u2500\u2501\u2550]/;
/** Where the lines of two columns meet */
const CROSSING = /[^\s:\-=\u2500\u2501\u2550]+/;

/** Takes an output apart into its tables and the text around them, without the empty lines between these. */
export function splitOutput(output: string): (string | Table)[] {
  const parts: (string | Table)[] = [];
  const lines = output.split("\n");
  let text: string[] = [];
  const endText = () => {
    const [first, last] = [text.findIndex((line) => line.trim()), text.findLastIndex((line) => line.trim())];
    if (first >= 0) parts.push(text.slice(first, last + 1).join("\n"));
    text = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const headers = cellsOf(lines[index]!);
    const rows: string[][] = [];
    let end = index + 1;
    if (headers.length > 1 && columnsOf(lines[end]) === headers.length) {
      for (end += 1; end < lines.length; end += 1) {
        const line = lines[end]!;
        const cells = cellsOf(line);
        if (cells.length === headers.length) rows.push(cells);
        else if (columnsOf(line) !== headers.length) break;
      }
    }
    if (rows.length === 0) {
      text.push(lines[index]!);
      continue;
    }
    // The line above the headers belongs to the table.
    if (columnsOf(text.at(-1)) === headers.length) text.pop();
    endText();
    parts.push(toTable(headers, rows));
    index = end - 1;
  }
  endText();
  return parts;
}

/** None if it is no row of a table */
function cellsOf(line: string): string[] {
  if (RULE.test(line) || !BAR.test(line)) return [];
  const cells = line.trim().split(BAR).map((cell) => cell.trim().replaceAll("\\|", "|"));
  return cells.slice(cells[0] ? 0 : 1, cells.at(-1) ? undefined : -1);
}

/** How many columns a line without text spans. 0 if it is something else */
function columnsOf(line = ""): number {
  return RULE.test(line) ? line.split(CROSSING).filter((part) => DASH.test(part)).length : 0;
}
