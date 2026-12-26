import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { Expert } from "../shared/chat.ts";
import { expertsDirectory, type Config } from "./config.ts";
import { isMissingFile, toProblem, UserError } from "./errors.ts";
import { readIfExists, resolvePath } from "./files.ts";

const PROFILE = "EXPERT.md";
const INDEX = join("knowledge", "index.md");
const FRONT_MATTER = /^---\r?\n(.*?)\r?\n---\r?\n?(.*)$/s;

const settingsSchema = z.strictObject({
  name: z.string().min(1).describe("Name shown to the user"),
  description: z
    .string()
    .min(1)
    .describe("Which requests it takes. tsukibito reads this to choose an expert"),
  model: z.string().min(1).optional().describe("Model id. Defaults to the model of the asker"),
  mcpServers: z
    .array(z.string())
    .optional()
    .describe("Names of the MCP servers to use. Defaults to all of them"),
  folders: z
    .array(z.string().min(1))
    .default([])
    .describe("Folders it may read. Its own folder is always readable"),
});

const fileName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, digits and hyphens");

/** A new expert as written by tsukibito */
export const draftSchema = settingsSchema.extend({
  id: fileName.describe("Folder name: lowercase letters, digits and hyphens"),
  instructions: z.string().describe("Scope, background and rules to keep"),
  skills: z
    .array(
      z.strictObject({
        name: fileName,
        description: z.string().min(1).describe("When to use the procedure"),
        body: z.string().min(1).describe("Steps and pitfalls"),
      }),
    )
    .default([]),
  knowledge: z
    .array(
      z.strictObject({
        name: fileName.describe("File name without .md. The table of contents is index"),
        body: z.string().min(1),
      }),
    )
    .default([])
    .describe("Confirmed facts, one file per thing"),
});

export type ExpertDraft = z.infer<typeof draftSchema>;

/** An expert as read from its folder */
export type ExpertProfile = {
  id: string;
  /** The folder of the expert */
  directory: string;
  name: string;
  description: string;
  model?: string;
  mcpServers?: string[];
  /** Absolute paths of other folders it may read */
  folders: string[];
  instructions: string;
  /** The content of knowledge/index.md */
  index: string;
};

export type DraftFile = { path: string; content: string };

/** The folders of the experts. They are read every time, so edits by hand take effect at once. */
export class Experts {
  readonly #directory: string;
  readonly #servers: Set<string>;

  constructor(config: Config, home: string) {
    this.#directory = expertsDirectory(config, home);
    this.#servers = new Set(Object.keys(config.mcpServers));
  }

  /** Includes experts that can't be read, with the reason. */
  list(): Expert[] {
    return this.#ids().map((id) => {
      try {
        const { name, description, model = null } = this.#read(id);
        return { id, name, description, model, problem: null };
      } catch (error) {
        return { id, name: id, description: "", model: null, problem: toProblem(error) };
      }
    });
  }

  /** Throws the reason if the expert doesn't exist or can't be read. */
  get(id: string): ExpertProfile {
    if (!this.#ids().includes(id)) throw new UserError("expert-not-found", id);
    return this.#read(id);
  }

  /** Throws the reason if the draft can't become an expert. */
  check({ id, mcpServers }: ExpertDraft): void {
    if (this.#ids().includes(id)) throw new UserError("expert-exists", id);
    this.#checkServers(mcpServers);
  }

  add(id: string, files: DraftFile[]): void {
    for (const { path, content } of files) {
      const target = join(this.#directory, id, path);
      mkdirSync(dirname(target), { recursive: true });
      // Fails rather than replacing a file that is already there.
      writeFileSync(target, content, { flag: "wx" });
    }
  }

  #ids(): string[] {
    try {
      return readdirSync(this.#directory, { withFileTypes: true })
        .filter((entry) => !entry.isFile() && !entry.name.startsWith("."))
        .map((entry) => entry.name)
        .sort();
    } catch (error) {
      if (isMissingFile(error)) return [];
      throw error;
    }
  }

  #read(id: string): ExpertProfile {
    const directory = join(this.#directory, id);
    const profile = readIfExists(join(directory, PROFILE));
    if (profile === null) throw new UserError("expert-profile-missing");

    const [, header, instructions] = FRONT_MATTER.exec(profile) ?? [];
    if (header === undefined || instructions === undefined) {
      throw new UserError("expert-settings-missing");
    }
    const settings = settingsSchema.safeParse(parse(header));
    if (!settings.success) {
      throw new UserError("expert-profile-invalid", z.prettifyError(settings.error));
    }
    this.#checkServers(settings.data.mcpServers);
    return {
      ...settings.data,
      id,
      directory,
      folders: settings.data.folders.map((folder) => resolvePath(folder, directory)),
      instructions: instructions.trim(),
      index: readIfExists(join(directory, INDEX))?.trim() ?? "",
    };
  }

  #checkServers(names: string[] = []): void {
    const unknown = names.filter((name) => !this.#servers.has(name));
    if (unknown.length > 0) throw new UserError("mcp-server-unknown", unknown.join(", "));
  }
}

export function draftFiles(draft: ExpertDraft): DraftFile[] {
  const { id: _, instructions, skills, knowledge, ...settings } = draft;
  return [
    { path: PROFILE, content: withFrontMatter(settings, instructions) },
    ...skills.map(({ name, description, body }) => ({
      path: `skills/${name}/SKILL.md`,
      content: withFrontMatter({ name, description }, body),
    })),
    ...knowledge.map(({ name, body }) => ({
      path: `knowledge/${name}.md`,
      content: `${body.trim()}\n`,
    })),
  ];
}

function withFrontMatter(settings: object, body: string): string {
  return `---\n${stringify(settings)}---\n\n${body.trim()}\n`;
}
