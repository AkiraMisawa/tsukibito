import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { Expert } from "../shared/chat.ts";
import type { Config } from "./config.ts";

const PROFILE = "EXPERT.md";
const INDEX = join("knowledge", "index.md");
const FRONT_MATTER = /^---\r?\n(.*?)\r?\n---\r?\n?(.*)$/s;

const settingsSchema = z.strictObject({
  name: z.string().min(1).describe("画面に出す名前"),
  description: z.string().min(1).describe("どんな依頼を任せるか。tsukibitoはこれを読んで振り分ける"),
  model: z.string().min(1).optional().describe("使うモデルのid。省略すると、頼んだ側と同じになる"),
  mcpServers: z
    .array(z.string())
    .optional()
    .describe("使うMCPサーバーの名前。省略すると、つないであるものをすべて使う"),
  folders: z
    .array(z.string().min(1))
    .default([])
    .describe("読んでよいフォルダー。専門家自身のフォルダーはいつも読める"),
});

const fileName = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "英小文字、数字、ハイフンで書く");

/** tsukibitoが作る、新しい専門家の下書き */
export const draftSchema = settingsSchema.extend({
  id: fileName.describe("フォルダーの名前。英小文字、数字、ハイフン"),
  instructions: z.string().describe("担当範囲、前提、守ること"),
  skills: z
    .array(
      z.strictObject({
        name: fileName,
        description: z.string().min(1).describe("どんなときに使う手順か"),
        body: z.string().min(1).describe("手順と注意点"),
      }),
    )
    .default([]),
  knowledge: z
    .array(
      z.strictObject({
        name: fileName.describe("ファイル名から.mdを除いたもの。索引はindex"),
        body: z.string().min(1),
      }),
    )
    .default([])
    .describe("確かめた事実。1つの物に1ファイル"),
});

export type ExpertDraft = z.infer<typeof draftSchema>;

/** フォルダーから読み込んだ専門家 */
export type ExpertProfile = {
  id: string;
  /** 専門家のフォルダー */
  directory: string;
  name: string;
  description: string;
  model?: string;
  mcpServers?: string[];
  /** 読んでよいフォルダーの絶対パス */
  folders: string[];
  instructions: string;
  /** 知識の索引の中身 */
  index: string;
};

export type DraftFile = { path: string; content: string };

/** 専門家のフォルダーの置き場。手で書き換えてもすぐ使えるように、毎回読み直す。 */
export class Experts {
  readonly #directory: string;
  readonly #servers: Set<string>;

  constructor(config: Config, home: string) {
    this.#directory = config.expertsDirectory
      ? resolvePath(config.expertsDirectory, home)
      : join(home, "experts");
    this.#servers = new Set(Object.keys(config.mcpServers));
  }

  /** 読めないものも、理由を付けて含める。 */
  list(): Expert[] {
    return this.#ids().map((id) => {
      try {
        const { name, description, model = null } = this.#read(id);
        return { id, name, description, model, problem: null };
      } catch (error) {
        const problem = (error as Error).message;
        return { id, name: id, description: "", model: null, problem };
      }
    });
  }

  /** 専門家を読み込む。いないときや読めないときは、理由を付けて例外にする。 */
  get(id: string): ExpertProfile {
    if (!this.#ids().includes(id)) throw new Error(`専門家「${id}」のフォルダーがありません`);
    return this.#read(id);
  }

  /** 下書きのまま専門家にできるかを確かめ、できなければ理由を付けて例外にする。 */
  check({ id, mcpServers }: ExpertDraft): void {
    if (this.#ids().includes(id)) throw new Error(`専門家「${id}」は既にいます`);
    this.#checkServers(mcpServers);
  }

  add(id: string, files: DraftFile[]): void {
    for (const { path, content } of files) {
      const target = join(this.#directory, id, path);
      mkdirSync(dirname(target), { recursive: true });
      // 同じ名前のものを消さないよう、既にあれば失敗させる。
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
      if (isMissing(error)) return [];
      throw error;
    }
  }

  #read(id: string): ExpertProfile {
    const directory = join(this.#directory, id);
    const profile = readIfExists(join(directory, PROFILE));
    if (profile === null) throw new Error(`${id}/${PROFILE} がありません`);

    const [, header, instructions] = FRONT_MATTER.exec(profile) ?? [];
    if (header === undefined || instructions === undefined) {
      throw new Error(`${id}/${PROFILE} の先頭に、--- で囲んだ設定がありません`);
    }
    const settings = settingsSchema.safeParse(parse(header));
    if (!settings.success) {
      throw new Error(`${id}/${PROFILE} の設定に誤りがあります\n${z.prettifyError(settings.error)}`);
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
    if (unknown.length > 0) {
      throw new Error(`MCPサーバー ${unknown.join(", ")} がconfig.jsonにありません`);
    }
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

/** ~ で始まるパスと、baseからの相対パスを絶対パスに直す。 */
function resolvePath(path: string, base: string): string {
  return resolve(base, path.replace(/^~(?=$|[/\\])/, homedir()));
}

function readIfExists(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}
