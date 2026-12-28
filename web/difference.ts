import { diffArrays, structuredPatch } from "diff";
import type { ExtraProps } from "react-markdown";

type Element = NonNullable<ExtraProps["node"]>;
type Content = Element["children"][number];

/** Part of a text in Markdown that stays, goes or comes. One that stays can have marked words */
export type Part = { kind: "same" | "old" | "new"; text: string };

/** What goes and comes between two parts that stay */
type Step = { old: string[]; new: string[]; same: string[] };

/** With more differences than this, everything counts as replaced. Finding them takes the square of it */
const MOST_CHANGES = 1000;
/** Longer differences are left out, because nobody reads them on the screen. */
const MOST_CHARACTERS = 100_000;
/** Lines that have less in common are easier to read one after the other. */
const LEAST_IN_COMMON = 1 / 3;

// They stand around marked words until the text is on the screen. Unicode keeps them out of every text.
const MARKS = { old: "\uFDD0", new: "\uFDD1", end: "\uFDD2" };
const ANY_MARK = /([\uFDD0-\uFDD3])/;
/** Stands for code while the words around it are found */
const ANY_CODE = "\uFDD3";
const MARK_IN_ADDRESS = /%EF%B7%9[0-2]/g;

const FENCE = /^\s*(`{3,}|~{3,})/;
/** What makes a line a heading, a quote or a point of a list */
const START = /^(?:\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s+)*/;
/** The line below the header of a table, or below a heading */
const RULE = /^[\s|:=-]+$/;
/** What means something in Markdown, so that a mark in it would be lost or break it */
const SYNTAX = /[\\`*_~[\]<>|#!&]/;
/** Code within a line, which a mark can stand around */
const CODE = /(`+)(?!`).*?[^`]\1(?!`)/g;
const ADDRESS = /:\/\/|\]|<|&#?\w+;/;
const CELL = /(?:\\.|[^|\\])+/g;

/** Compares two texts in Markdown so that the result can be shown as one text. */
export function compareMarkdown(before: string, after: string): Part[] {
  const parts: Part[] = [];
  for (const step of compare(blocksOf(before), blocksOf(after))) {
    for (const { kind, text } of partsOf(step, mergeBlocks)) {
      const last = parts.at(-1);
      // Points of a list that follow each other are one list.
      if (last?.kind === kind) last.text += `\n\n${text}`;
      else parts.push({ kind, text });
    }
  }
  return parts;
}

/** Compares two texts line by line. null if there is too much to show */
export function compareLines(before: string, after: string): string | null {
  const patch = structuredPatch("", "", before, after, "", "", {
    context: 3,
    maxEditLength: MOST_CHANGES,
  });
  const lines = patch?.hunks.flatMap(({ oldStart, newStart, lines }) => [
    `@@ -${oldStart} +${newStart} @@`,
    ...lines,
  ]);
  const text = lines?.join("\n") ?? null;
  return text !== null && text.length > MOST_CHARACTERS ? null : text;
}

/** Shows the marks in a text as deleted and inserted words. For react-markdown */
export function showMarks() {
  return (tree: { children: Content[] }) => {
    let tagName: "del" | "ins" | null = null;
    const show = (child: Content): Content[] => {
      if (child.type === "element") {
        const { href } = child.properties;
        if (typeof href === "string") child.properties.href = href.replace(MARK_IN_ADDRESS, "");
        child.children = child.children.flatMap(show);
      }
      if (child.type !== "text") return [child];
      return child.value.split(ANY_MARK).flatMap((value): Content[] => {
        if (ANY_MARK.test(value)) {
          tagName = value === MARKS.old ? "del" : value === MARKS.new ? "ins" : null;
          return [];
        }
        if (!value) return [];
        const text = { type: "text" as const, value };
        return [tagName ? { type: "element", tagName, properties: {}, children: [text] } : text];
      });
    };
    tree.children = tree.children.flatMap(show);
  };
}

function compare(before: string[], after: string[]): Step[] {
  const steps: Step[] = [{ old: [], new: [], same: [] }];
  const comparator = (old: string, now: string) => old === now || unnumbered(old) === unnumbered(now);
  const changes = diffArrays(before, after, { comparator, maxEditLength: MOST_CHANGES }) ?? [
    { value: before, removed: true, added: false },
    { value: after, removed: false, added: true },
  ];
  for (const { value, added, removed } of changes) {
    if ((added || removed) && steps.at(-1)!.same.length > 0) steps.push({ old: [], new: [], same: [] });
    steps.at(-1)![added ? "new" : removed ? "old" : "same"].push(...value);
  }
  return steps;
}

/** A new point in a list gives the ones below it another number, but doesn't change them. */
function unnumbered(line: string): string {
  return line.replace(/(?<=^\s*)\d+(?=[.)]\s)/, "1");
}

/** Puts together what has become something else. The rest goes before anything new comes. */
function partsOf(step: Step, merge: (old: string, now: string) => string | null): Part[] {
  const parts: Part[] = [];
  let coming: Part[] = [];
  for (let index = 0; index < Math.max(step.old.length, step.new.length); index++) {
    const [old, now] = [step.old[index], step.new[index]];
    const both = old && now ? merge(old, now) : null;
    if (both) {
      parts.push(...coming, { kind: "same", text: both });
      coming = [];
    } else {
      if (old) parts.push({ kind: "old", text: old });
      if (now) coming.push({ kind: "new", text: now });
    }
  }
  return [...parts, ...coming, ...step.same.map((text) => ({ kind: "same" as const, text }))];
}

/** Paragraphs, tables, lists and so on. What is indented belongs to what stands above it. */
function blocksOf(text: string): string[] {
  const blocks: string[][] = [[]];
  let fence: string | undefined;
  for (const line of text.replaceAll(new RegExp(ANY_MARK, "g"), "").split(/\r?\n/)) {
    const mark = FENCE.exec(line)?.[1];
    if (line.trim() || fence) blocks.at(-1)!.push(line);
    else if (blocks.at(-1)!.length > 0) blocks.push([]);
    if (mark && !fence) fence = mark;
    else if (mark && line.trim().startsWith(fence!)) fence = undefined;
  }
  return blocks
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join("\n"))
    .reduce<string[]>((all, block) => {
      const isInside = /^\s/.test(block) && all.length > 0;
      return isInside ? all.with(-1, `${all.at(-1)}\n\n${block}`) : [...all, block];
    }, []);
}

/** Puts two versions of a block into one, with marks. null if they have to stand below each other */
function mergeBlocks(before: string, after: string): string | null {
  const kindOf = (block: string) => START.exec(unnumbered(block))![0] + block.startsWith("|");
  const isFixed = (block: string) => /^\s*(?:`{3}|~{3}|<)/m.test(block);
  if (isFixed(before) || isFixed(after) || kindOf(before) !== kindOf(after)) return null;
  const lines: string[] = [];
  for (const step of compare(before.split("\n"), after.split("\n"))) {
    if ([...step.old, ...step.new].some((line) => RULE.test(line))) return null;
    for (const { kind, text } of partsOf(step, mergeLines)) {
      lines.push(kind === "same" ? text : markLine(text, kind));
    }
  }
  return lines.join("\n");
}

function mergeLines(before: string, after: string): string | null {
  const [formerStart, start] = [START.exec(before)![0], START.exec(after)![0]];
  if (unnumbered(formerStart) !== unnumbered(start) || ADDRESS.test(before + after)) return null;
  const words = compare(wordsOf(before.slice(formerStart.length)), wordsOf(after.slice(start.length)));
  // Changed words with nothing but a space between them are one change.
  const steps = words.reduce<Step[]>((all, step) => {
    const last = all.at(-1);
    if (!last || last.same.join("").trim()) return [...all, step];
    const [old, now] = [[...last.old, ...last.same], [...last.new, ...last.same]];
    return all.with(-1, { ...step, old: [...old, ...step.old], new: [...now, ...step.new] });
  }, []);
  const isSyntax = (word: string) => SYNTAX.test(word.replace(CODE, ""));
  if (steps.some((step) => [...step.old, ...step.new].some(isSyntax))) return null;
  const kept = steps.flatMap(({ same }) => same).join("").length;
  if (kept < Math.max(before.length, after.length) * LEAST_IN_COMMON) return null;
  const texts = steps.map((step) =>
    [mark(step.old.join(""), "old"), mark(step.new.join(""), "new"), ...step.same].join(""),
  );
  return start + texts.join("");
}

function markLine(line: string, kind: "old" | "new"): string {
  const [start] = START.exec(line)!;
  // The cells of a table, or everything if it isn't one
  return start + line.slice(start.length).replace(CELL, (cell) => (cell.trim() ? mark(cell, kind) : cell));
}

const mark = (text: string, kind: "old" | "new") => (text ? MARKS[kind] + text + MARKS.end : "");

/** Japanese has no spaces between words, so the browser has to know where they end. Code is one word. */
function wordsOf(text: string): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  const split = (part: string) => Array.from(segmenter.segment(part), ({ segment }) => segment);
  const codes = Array.from(text.matchAll(CODE), ([code]) => code);
  return text
    .replace(CODE, ANY_CODE)
    .split(ANY_CODE)
    .flatMap((part, index) => [...split(part), ...codes.slice(index, index + 1)]);
}
