import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import {
  applyEdits,
  findNodeAtLocation,
  getNodeValue,
  modify,
  parseTree,
  printParseErrorCode,
  type JSONPath,
  type ModificationOptions,
  type Node,
  type ParseError,
} from "jsonc-parser";
import { z } from "zod";
import { configSchema, type Config, type ConfigFile } from "../shared/config.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explainSchema, type SettingSchema } from "../shared/settings.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson, writeText } from "./files.ts";

// config.json is edited by the settings page and by hand. It can have comments, and changes on the
// page keep them.

const SCHEMA_FILE = "config.schema.json";
const EMPTY = "{}\n";

export function configPath(home: string): string {
  return join(home, "config.json");
}

export function readConfigText(home: string): string {
  const text = readIfExists(configPath(home));
  return text?.trim() ? text : EMPTY;
}

/** Writes the schema, with explanations for editors, and the file if there is none yet. */
export function prepareConfigFile(home: string, texts: Texts): void {
  mkdirSync(home, { recursive: true });
  writeJson(join(home, SCHEMA_FILE), {
    ...explainSchema(jsonSchema(), texts),
    // Editors take these from VS Code. Without them, it marks comments as mistakes.
    allowComments: true,
    allowTrailingCommas: true,
  });
  if (readIfExists(configPath(home)) === null) {
    writeText(configPath(home), addSchema(EMPTY));
  }
}

export function jsonSchema(): SettingSchema {
  return z.toJSONSchema(configSchema, { io: "input", target: "draft-7" }) as SettingSchema;
}

export function parseConfig(text: string): Config {
  const { tree, values } = readTree(text);
  const result = configSchema.safeParse(values);
  if (result.success) return result.data;
  const mistakes = result.error.issues.map((issue) => {
    const keys = issue.code === "unrecognized_keys" ? issue.keys.slice(0, 1) : [];
    const path = issue.path.map((part) => (typeof part === "number" ? part : String(part)));
    const place = path.length > 0 ? `${path.join(".")}: ` : "";
    return `${lineOf(text, nearestNode(tree, [...path, ...keys]).offset)} ${place}${issue.message}`;
  });
  throw new UserError("config-invalid", mistakes.join("\n"));
}

/** What the file says, without the defaults */
export function readValues(text: string): ConfigFile {
  return readTree(text).values as ConfigFile;
}

/** Changes one setting and leaves the rest of the text alone. Without a value, it is removed. */
export function changeSetting(text: string, path: string[], value: unknown): string {
  // Editing around a mistake could make it worse.
  parseConfig(text);
  let changed = value === undefined ? edit(text, path, value) : set(text, path, value);
  if (value === undefined) {
    // Settings that were together in an object leave it empty behind.
    for (let parent = path.slice(0, -1); parent.length > 0; parent = parent.slice(0, -1)) {
      const node = findNodeAtLocation(parseTree(changed)!, parent);
      if (node?.type !== "object" || node.children!.length > 0) break;
      changed = edit(changed, parent, undefined);
    }
  }
  return addSchema(changed);
}

function set(text: string, path: string[], value: unknown): string {
  // A new entry comes right behind the last one, before a comment on its line. So the comment is
  // taken out for a moment, or it would belong to the new entry.
  const last = lastEntry(text, path);
  const end = last ? endOf(text, last) : text.length;
  const comment = /^,?([ \t]*(?:\/\/.*|\/\*.*?\*\/))/.exec(text.slice(end))?.[1];
  if (!last || !comment) return edit(text, path, value);
  const start = text.indexOf(comment, end);
  const changed = edit(text.slice(0, start) + text.slice(start + comment.length), path, value);
  const comma = endOf(changed, last) + 1;
  return changed.slice(0, comma) + comment + changed.slice(comma);
}

/** The path of what a new entry would come after, or undefined if there is an entry already */
function lastEntry(text: string, path: string[]): string[] | undefined {
  const tree = parseTree(text)!;
  if (findNodeAtLocation(tree, path)) return undefined;
  const parent = path.slice(0, -1);
  const node = findNodeAtLocation(tree, parent);
  if (!node) return lastEntry(text, parent);
  const name = node.children!.at(-1)?.children![0]!.value;
  return name && [...parent, name];
}

function endOf(text: string, path: string[]): number {
  const node = findNodeAtLocation(parseTree(text)!, path)!;
  return node.offset + node.length;
}

/** Tells editors where the schema is, unless the file already says so. */
function addSchema(text: string): string {
  const { values } = readTree(text);
  if ("$schema" in values) return text;
  return edit(text, ["$schema"], `./${SCHEMA_FILE}`, { getInsertionIndex: () => 0 });
}

function edit(text: string, path: string[], value: unknown, options: ModificationOptions = {}): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const formattingOptions = { insertSpaces: true, tabSize: 2, eol };
  return applyEdits(text, modify(text, path, value, { formattingOptions, ...options }));
}

function readTree(text: string): { tree: Node; values: object } {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  const [first] = errors;
  if (first) {
    const reason = printParseErrorCode(first.error).replace(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase();
    throw new UserError("config-invalid", `${lineOf(text, first.offset)} ${reason}`);
  }
  if (tree?.type !== "object") {
    throw new UserError("config-invalid", `${lineOf(text, 0)} The file has to be an object, {}`);
  }
  return { tree, values: getNodeValue(tree) };
}

/** The place itself, or the closest one around it if something is missing there */
function nearestNode(tree: Node, path: JSONPath): Node {
  const node = findNodeAtLocation(tree, path);
  if (!node) return nearestNode(tree, path.slice(0, -1));
  // The name of the setting stands before its value.
  return node.parent?.type === "property" ? node.parent : node;
}

function lineOf(text: string, offset: number): string {
  const line = text.slice(0, offset).split("\n").length;
  return `${basename(configPath(""))}:${line}`;
}
