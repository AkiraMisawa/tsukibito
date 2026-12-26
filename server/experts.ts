import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { Expert, ExpertFolder, ModelChoice } from "../shared/chat.ts";
import { efforts } from "../shared/effort.ts";
import { expertsDirectory, facesPath, type Config } from "./config.ts";
import { isMissingFile, toProblem, UserError } from "./errors.ts";
import { Faces } from "./faces.ts";
import { readIfExists, resolvePath } from "./files.ts";
import { addressesSchema, toRepository, type Repository } from "./repositoryAddress.ts";

const PROFILE = "EXPERT.md";
const INDEX = join("knowledge", "index.md");
/** The settings at the start of a Markdown file, and the rest of it */
export const FRONT_MATTER = /^---\r?\n(.*?)\r?\n---\r?\n?(.*)$/s;

const settingsSchema = z.strictObject({
  name: z.string().min(1).describe("Name shown to the user"),
  description: z
    .string()
    .min(1)
    .describe("Which requests it takes. tsukibito reads this to choose an expert"),
  model: z.string().min(1).optional().describe("Model id. Defaults to the model of the asker"),
  effort: z
    .enum(efforts)
    .optional()
    .describe("How much the model thinks. Set it only if the field is unusually simple or hard"),
  mcpServers: z
    .array(z.string())
    .optional()
    .describe("Names of the MCP servers to use. Defaults to all of them"),
  folders: z.array(z.string().min(1)).default([]),
  repositories: addressesSchema
    .default([])
    .describe("Addresses of the Git repositories whose code it may change"),
});

const fileName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, digits and hyphens");

/** A new expert as written by tsukibito */
export const draftSchema = settingsSchema.extend({
  id: fileName.describe("Folder name: lowercase letters, digits and hyphens"),
  folders: z
    .array(
      z.strictObject({
        name: fileName.describe("Short name"),
        path: z.string().min(1).describe("Where it is on this computer"),
      }),
    )
    .default([])
    .describe("Folders it may read. Its own folder is always readable"),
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
  usual: ModelChoice;
  recommended: ModelChoice;
  chosen: ModelChoice;
  mcpServers?: string[];
  folders: ExpertFolder[];
  /** Whose code it may change */
  repositories: Repository[];
  instructions: string;
  /** The content of knowledge/index.md */
  index: string;
};

/** What the settings of this user say about the experts */
export type ExpertChoices = {
  read: () => Config["experts"];
  /** Changes one of them, such as ["stock", "model"] */
  change: (path: string[], value: unknown) => Promise<void>;
};

/** The folders of the experts. They are read every time, so edits by hand take effect at once. */
export class Experts {
  readonly #directory: string;
  readonly #home: string;
  readonly #servers: Set<string>;
  readonly #faces: Faces;
  readonly #choices: ExpertChoices;

  constructor(config: Config, home: string, choices: ExpertChoices) {
    this.#home = home;
    this.#choices = choices;
    this.#directory = expertsDirectory(config, home);
    this.#servers = new Set(Object.keys(config.mcpServers));
    this.#faces = new Faces(facesPath(home));
  }

  /** Includes experts that can't be read, with the reason. */
  list(): Expert[] {
    const ids = this.#ids();
    const faces = this.#faces.of(ids);
    return ids.map((id, index) => {
      const face = faces[index]!;
      try {
        const { name, description, usual, recommended, chosen, folders } = this.#read(id);
        return { id, name, description, face, usual, recommended, chosen, folders, problem: null };
      } catch (error) {
        const none = { model: null, effort: null };
        const choices = { usual: none, recommended: none, chosen: none, folders: [] };
        return { id, name: id, description: "", face, ...choices, problem: toProblem(error) };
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

  /** Creates the expert. The places of its folders go into the settings of this user. */
  async add(draft: ExpertDraft): Promise<void> {
    const { id, folders } = draft;
    for (const { path, content } of draftFiles(draft)) {
      const target = join(this.#directory, id, path);
      mkdirSync(dirname(target), { recursive: true });
      // Fails rather than replacing a file that is already there.
      writeFileSync(target, content, { flag: "wx" });
    }
    for (const { name, path } of folders) await this.#choices.change([id, "folders", name], path);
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
    const { name, description, mcpServers, folders, repositories } = settings.data;
    const { model = null, effort = null } = settings.data;
    this.#checkServers(mcpServers);
    const chosen = { model: null, effort: null, ...this.#choices.read()[id] };
    return {
      ...{ id, directory, name, description, mcpServers },
      usual: { model: chosen.model ?? model, effort: chosen.effort ?? effort },
      recommended: { model, effort },
      chosen: { model: chosen.model, effort: chosen.effort },
      folders: folders.map((folder) => this.#locate(folder, id)),
      repositories: repositories.map((address) => toRepository(address, directory)),
      instructions: instructions.trim(),
      index: readIfExists(join(directory, INDEX))?.trim() ?? "",
    };
  }

  /** Finds a folder that an expert names. Only the user's own settings say where it may read. */
  #locate(name: string, expert: string): ExpertFolder {
    const choices = this.#choices.read();
    const own = choices[expert]?.folders?.[name];
    if (own) return { name, path: resolvePath(own, this.#home), suggestion: null };
    if (/^~|[\\/]/.test(name)) {
      return { name, path: null, suggestion: resolvePath(name, join(this.#directory, expert)) };
    }
    // Another expert may use the same folder.
    const [other] = Object.values(choices).flatMap(({ folders }) => folders?.[name] ?? []);
    return { name, path: null, suggestion: other ? resolvePath(other, this.#home) : null };
  }

  #checkServers(names: string[] = []): void {
    const unknown = names.filter((name) => !this.#servers.has(name));
    if (unknown.length > 0) throw new UserError("mcp-server-unknown", unknown.join(", "));
  }
}

/** Everything that would be saved for a new expert, for the user to check */
export function describeDraft(draft: ExpertDraft): string {
  const files = draftFiles(draft).map(({ path, content }) => `■ ${path}\n${content}`);
  const places = draft.folders.map(({ name, path }) => `${name}: ${path}\n`);
  return [...files, ...(places.length > 0 ? [`■ config.json\n${places.join("")}`] : [])].join("\n");
}

function draftFiles(draft: ExpertDraft): { path: string; content: string }[] {
  const { id: _, instructions, skills, knowledge, folders, repositories, ...others } = draft;
  const settings = {
    ...others,
    ...(folders.length > 0 && { folders: folders.map(({ name }) => name) }),
    ...(repositories.length > 0 && { repositories }),
  };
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
