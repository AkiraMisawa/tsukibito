import { existsSync, mkdirSync, readdirSync, writeFileSync, type Dirent } from "node:fs";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { Expert, ExpertFolder, ModelChoice } from "../shared/chat.ts";
import { efforts } from "../shared/effort.ts";
import { SITE, type Target } from "../shared/permissions.ts";
import { expertsDirectory, facesPath, sharedExperts, type Config } from "./config.ts";
import { isMissingFile, toProblem, UserError } from "./errors.ts";
import { Faces } from "./faces.ts";
import { readIfExists, resolvePath } from "./files.ts";
import { addressesSchema, toRepository, type Repository } from "./repositoryAddress.ts";

export const PROFILE = "EXPERT.md";
const INDEX = join("knowledge", "index.md");
/** The settings at the start of a Markdown file, and the rest of it */
export const FRONT_MATTER = /^---\r?\n(.*?)\r?\n---\r?\n?(.*)$/s;

const settingsSchema = z.strictObject({
  name: z.string().min(1).describe("Name shown to the user"),
  description: z
    .string()
    .min(1)
    .describe("Which requests it takes. tsukibito reads this to choose an expert"),
  translations: z
    .record(z.string(), z.strictObject({ name: z.string().min(1), description: z.string().min(1) }))
    .default({}),
  model: z.string().min(1).optional().describe("Model id. Defaults to the model of the asker"),
  effort: z
    .enum(efforts)
    .optional()
    .describe("How much the model thinks. Set it only if the field is unusually simple or hard"),
  mcpServers: z
    .array(z.string())
    .optional()
    .describe("Names of the MCP servers to use. Defaults to all of them"),
  sites: z
    .array(z.string().regex(SITE, "Use a site such as wiki.example.com or *.example.com"))
    .optional()
    .describe("Sites it opens, such as wiki.example.com"),
  folders: z.array(z.string().min(1)).default([]),
  repositories: addressesSchema
    .default([])
    .describe("Addresses of the Git repositories whose code it may change"),
});

const fileName = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Use lowercase letters, digits and hyphens");

/** A new expert as written by tsukibito */
export const draftSchema = settingsSchema.omit({ translations: true }).extend({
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
  translations: Expert["translations"];
  usual: ModelChoice;
  recommended: ModelChoice;
  chosen: ModelChoice;
  mcpServers?: string[];
  folders: ExpertFolder[];
  /** The sites and MCP servers that it names */
  uses: Target[];
  /** Whose code it may change */
  repositories: Repository[];
  instructions: string;
  /** The content of knowledge/index.md */
  index: string;
};

/** Where the folder of an expert is, and whether it comes from the shared repository */
export type Place = { directory: string; shared: boolean };

/** What the settings of this user say about the experts */
export type ExpertChoices = {
  read: () => Config["experts"];
  /** Changes one of them, such as ["stock", "model"] */
  change: (path: string[], value: unknown) => Promise<void>;
};

/**
 * The user's own experts and the shared ones. An own expert counts more than a shared one with the
 * same id. The folders are read every time, so edits by hand take effect at once.
 */
export class Experts {
  readonly #directory: string;
  readonly #sharedDirectory: string | null;
  readonly #home: string;
  readonly #servers: Set<string>;
  readonly #faces: Faces;
  readonly #choices: ExpertChoices;

  constructor(config: Config, home: string, choices: ExpertChoices) {
    this.#home = home;
    this.#choices = choices;
    this.#directory = expertsDirectory(config, home);
    this.#sharedDirectory = sharedExperts(config, home)?.directory ?? null;
    this.#servers = new Set(Object.keys(config.mcpServers));
    this.#faces = new Faces(facesPath(home));
  }

  /** Includes experts that can't be read, with the reason. */
  list(): Expert[] {
    const found = this.#find();
    const faces = this.#faces.of([...found.keys()]);
    return [...found].map(([id, { shared }], index) => {
      const { onlyHere = false } = this.#choices.read()[id] ?? {};
      const about = { id, shared, onlyHere, face: faces[index]! };
      try {
        const { name, description, translations, usual, recommended, chosen, folders, uses } = this.#read(id);
        const choices = { usual, recommended, chosen, folders, uses };
        return { ...about, name, description, translations, ...choices, problem: null };
      } catch (error) {
        const none = { model: null, effort: null };
        const choices = { usual: none, recommended: none, chosen: none, folders: [], uses: [] };
        return { ...about, name: id, description: "", translations: {}, ...choices, problem: toProblem(error) };
      }
    });
  }

  /** Throws the reason if the expert doesn't exist or can't be read. */
  get(id: string): ExpertProfile {
    return this.#read(id);
  }

  /** Throws if there is no such expert. */
  place(id: string): Place {
    const place = this.#find().get(id);
    if (!place) throw new UserError("expert-not-found", id);
    return place;
  }

  /** Throws the reason if the draft can't become an expert. */
  check({ id, mcpServers }: ExpertDraft): void {
    if (this.#find().has(id)) throw new UserError("expert-exists", id);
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

  /** The folders of all experts by id, in the order of the ids */
  #find(): Map<string, Place> {
    const found = new Map<string, Place>();
    const add = (shared: boolean) => (entry: Dirent) =>
      found.set(entry.name, { directory: join(entry.parentPath, entry.name), shared });
    if (this.#sharedDirectory) sharedFolders(this.#sharedDirectory).forEach(add(true));
    foldersIn(this.#directory)
      // Something may be left of an own expert that has become a shared one.
      .filter((entry) => !entry.isFile() && (!found.has(entry.name) || hasProfile(entry)))
      .forEach(add(false));
    return new Map([...found.keys()].sort().map((id) => [id, found.get(id)!]));
  }

  #read(id: string): ExpertProfile {
    const { directory } = this.place(id);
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
    const { name, description, translations, mcpServers, sites = [], folders, repositories } = settings.data;
    const { model = null, effort = null } = settings.data;
    this.#checkServers(mcpServers);
    const chosen = { model: null, effort: null, ...this.#choices.read()[id] };
    return {
      ...{ id, directory, name, description, translations, mcpServers },
      usual: { model: chosen.model ?? model, effort: chosen.effort ?? effort },
      recommended: { model, effort },
      chosen: { model: chosen.model, effort: chosen.effort },
      folders: folders.map((folder) => this.#locate(folder, id, directory)),
      uses: [
        ...sites.map((target) => ({ kind: "site" as const, target })),
        ...(mcpServers ?? []).map((target) => ({ kind: "tools" as const, target })),
      ],
      repositories: repositories.map((address) => toRepository(address, directory)),
      instructions: instructions.trim(),
      index: readIfExists(join(directory, INDEX))?.trim() ?? "",
    };
  }

  /** Finds a folder that an expert names. Only the user's own settings say where it may read. */
  #locate(name: string, expert: string, directory: string): ExpertFolder {
    const choices = this.#choices.read();
    const own = choices[expert]?.folders?.[name];
    if (own) return { name, path: resolvePath(own, this.#home), suggestion: null };
    if (/^~|[\\/]/.test(name)) {
      return { name, path: null, suggestion: resolvePath(name, directory) };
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

/** The experts in the copy of a repository. It can have other folders, too. */
export function sharedFolders(directory: string): Dirent[] {
  return foldersIn(directory).filter(
    // A link could lead anywhere on this computer.
    (entry) => entry.isDirectory() && hasProfile(entry),
  );
}

const hasProfile = ({ parentPath, name }: Dirent) => existsSync(join(parentPath, name, PROFILE));

function foldersIn(directory: string): Dirent[] {
  try {
    return readdirSync(directory, { withFileTypes: true }).filter(({ name }) => !name.startsWith("."));
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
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

export function withFrontMatter(settings: object, body: string): string {
  return `---\n${stringify(settings)}---\n\n${body.trim()}\n`;
}
