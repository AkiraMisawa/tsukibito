import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { en } from "../shared/locales/en.ts";
import type { Standard, StandardDraft } from "../shared/standards.ts";
import { isMissingFile, toProblem, UserError } from "./errors.ts";
import { FRONT_MATTER, withFrontMatter } from "./experts.ts";
import { writeText } from "./files.ts";
import { idFrom } from "./ids.ts";
import { addressSchema, isSameOnWeb, type Repository } from "./repositoryAddress.ts";

/** In the folder of the app, and in the repository with the shared experts */
export const STANDARDS = "standards";
/** Those of the app that are for every repository. The user chooses where the others count */
const EVERYWHERE = ["architecture", "code"];

const name = z.string().trim().min(1);
const headerSchema = z.strictObject({ name, repositories: z.array(addressSchema).nullable().default(null) });

export const standardSchema = z.strictObject({
  name,
  // Each one is a line of the file.
  items: z.array(z.string().transform((text) => text.replace(/\s+/g, " ").trim()).pipe(z.string().min(1))).min(1),
  repositories: z.array(addressSchema).nullable(),
});

type Found = Pick<Standard, "source" | "replaces"> & { read: () => StandardDraft };

/**
 * What the user wants to hold in code, which every review answers item by item. One of the user
 * counts more than one of the team with the same id, and that more than one of the app. The files
 * are read every time, so edits by hand take effect at once.
 */
export class Standards {
  readonly #own: string;
  readonly #shared: string | null;

  /** `shared` is the copy of the repository with the shared experts. */
  constructor(home: string, shared: string | null) {
    this.#own = join(home, STANDARDS);
    this.#shared = shared && join(shared, STANDARDS);
  }

  /** Includes those that can't be read, with the reason. */
  list(): Standard[] {
    return [...this.#find()].map(([id, { read, ...about }]) => {
      try {
        return { id, ...about, ...read(), problem: null };
      } catch (error) {
        return { id, ...about, name: id, items: [], repositories: null, problem: toProblem(error) };
      }
    });
  }

  /** Throws if one can't be read, because it might be for this repository. */
  forRepository(address: string): Standard[] {
    return this.list().filter(({ problem, repositories }) => {
      if (problem) throw new UserError(problem.code, problem.detail);
      return repositories?.some((one) => isSameOnWeb(one, address)) ?? true;
    });
  }

  /** Returns the id. */
  add(draft: StandardDraft): string {
    const id = idFrom(draft.name, "standard", [...this.#find().keys()]);
    this.#write(id, draft);
    return id;
  }

  /** What the team or the app has stays as it is. An own one then stands in for it. */
  change(id: string, draft: StandardDraft): void {
    this.#get(id);
    this.#write(id, draft);
  }

  /** Deletes an own one. What it stood in for counts again. */
  remove(id: string): void {
    if (this.#get(id).source !== "own") throw new UserError("standard-not-found", id, 404);
    rmSync(join(this.#own, `${id}.md`));
  }

  /**
   * The standard that takes another item from a review of a repository: the one with this id, or
   * else the user's own for this repository only, which may not exist yet.
   */
  target(repository: Repository, id?: string): { id?: string; draft: StandardDraft } {
    const found = this.forRepository(repository.address).find((one) => {
      if (id !== undefined) return one.id === id;
      // Another one with a single repository may get more of them later.
      return one.source === "own" && one.name === repository.name && one.repositories?.length === 1;
    });
    if (found?.source === "shared") throw new Error(`The team shares "${found.name}", so it changes only there`);
    if (found) return { id: found.id, draft: toDraft(found) };
    if (id !== undefined) throw new UserError("standard-not-found", id, 404);
    return { draft: { name: repository.name, items: [], repositories: [repository.address] } };
  }

  addItem(item: string, repository: Repository, wanted?: string): void {
    const { id, draft } = this.target(repository, wanted);
    const longer = standardSchema.parse({ ...draft, items: [...draft.items, item] });
    if (id === undefined) this.add(longer);
    else this.change(id, longer);
  }

  #get(id: string): Found {
    const found = this.#find().get(id);
    if (!found) throw new UserError("standard-not-found", id, 404);
    return found;
  }

  #find(): Map<string, Found> {
    const found = new Map<string, Found>();
    const add = (id: string, source: Standard["source"], read: Found["read"]) =>
      found.set(id, { source, replaces: found.has(id), read });
    for (const [id, { name, items }] of Object.entries(en.standards.builtIn)) {
      add(id, "app", () => ({ name, items, repositories: EVERYWHERE.includes(id) ? null : [] }));
    }
    for (const source of ["shared", "own"] as const) {
      const directory = source === "own" ? this.#own : this.#shared;
      for (const file of directory ? filesIn(directory) : []) {
        add(file.slice(0, -".md".length), source, () => readStandard(join(directory!, file), file));
      }
    }
    return found;
  }

  #write(id: string, { name, items, repositories }: StandardDraft): void {
    mkdirSync(this.#own, { recursive: true });
    const header = { name, ...(repositories && { repositories }) };
    const body = items.map((item) => `- ${item}`).join("\n");
    writeText(join(this.#own, `${id}.md`), withFrontMatter(header, body));
  }
}

const toDraft = ({ name, items, repositories }: Standard): StandardDraft => ({ name, items, repositories });

function filesIn(directory: string): string[] {
  try {
    return readdirSync(directory, { withFileTypes: true })
      // A link could lead anywhere on this computer.
      .filter((entry) => entry.isFile() && /^(?!readme\.md$)[^.].*\.md$/i.test(entry.name))
      .map(({ name }) => name)
      .sort();
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
  }
}

function readStandard(path: string, file: string): StandardDraft {
  try {
    const [, header, body = ""] = FRONT_MATTER.exec(readFileSync(path, "utf8")) ?? [];
    const settings = headerSchema.safeParse(parse(header ?? "") ?? {});
    if (!settings.success) throw new Error(z.prettifyError(settings.error));
    const items = itemsIn(body);
    if (items.length === 0) throw new Error("There is no list with - in it");
    return { ...settings.data, items };
  } catch (error) {
    throw new UserError("standard-invalid", `${file}: ${(error as Error).message}`);
  }
}

/** Every entry of the lists in a text. What is between them is for people only. */
function itemsIn(body: string): string[] {
  const items: string[] = [];
  let isOpen = false;
  for (const line of body.split(/\r?\n/)) {
    const [, item] = /^\s*(?:[-*+]|\d+[.)])\s+(.*\S)/.exec(line) ?? [];
    if (item) items.push(item);
    else if (isOpen && line.trim() && !line.startsWith("#")) items.push(`${items.pop()} ${line.trim()}`);
    else isOpen = false;
    if (item) isOpen = true;
  }
  return items;
}
