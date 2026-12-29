import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import type { UploadedFile } from "../shared/chat.ts";
import { ATTACHED, type SentFile } from "../shared/projects.ts";
import { UserError } from "./errors.ts";
import { decodeText, readIfExists, writeJson } from "./files.ts";
import { isSecretFile } from "./secretText.ts";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/**
 * A longer text doesn't go along with the message, because the SDKs send it again with every one
 * after it. This is about 6000 tokens.
 */
const MAX_SHOWN_BYTES = 20_000;
/** Digits of the checksum that name a folder */
const PLACE_LENGTH = 32;
/** Those that name a file for the other conversations of its project */
const SHORT_LENGTH = 8;
export const PDF = "application/pdf";

/** Formats that models can look at, and PDFs, recognized by their first bytes */
const BINARY_TYPES = [
  { mimeType: "image/png", ending: ".png", matches: (b: Buffer) => b.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n" },
  { mimeType: "image/jpeg", ending: ".jpg", matches: (b: Buffer) => b.toString("latin1", 0, 3) === "\xff\xd8\xff" },
  { mimeType: "image/gif", ending: ".gif", matches: (b: Buffer) => b.toString("latin1", 0, 4) === "GIF8" },
  {
    mimeType: "image/webp",
    ending: ".webp",
    matches: (b: Buffer) =>
      b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
  },
  { mimeType: PDF, ending: ".pdf", matches: (b: Buffer) => b.toString("latin1", 0, 5) === "%PDF-" },
];

/** A file that the user has just sent, in a form that a model can read */
export type Upload = { name: string; mimeType: string; bytes: Buffer };

/** A file of a conversation */
export type Attachment = {
  /** No other file of the conversation has the same */
  name: string;
  mimeType: string;
  /** In bytes */
  size: number;
  /** Where its content is, relative to the folder with those of all conversations */
  place: string;
  /** The conversation that the user attached it to. Not set if that was before the app noted it, like the next one */
  from?: string;
  /** When that was, in ISO 8601 */
  attachedAt?: string;
};

/** What goes to the model along with a message */
export type ShownFile = {
  name: string;
  mimeType: string;
  /** Base64 */
  data: string;
};

/** Throws if no model can read it. */
export function toUpload({ name: given, data }: UploadedFile): Upload {
  // The name stands between quotation marks in what the model gets.
  const name = given.replaceAll(/["<>\p{Cc}]/gu, "_");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_FILE_BYTES) throw new UserError("attachment-too-large", name);

  const mimeType = binaryType(bytes);
  if (mimeType) return { name, mimeType, bytes };

  const text = decodeText(bytes);
  if (text === null) throw new UserError("attachment-unreadable", name);
  return { name, mimeType: "text/plain", bytes: Buffer.from(text) };
}

/** undefined for anything but images and PDFs */
export function binaryType(bytes: Buffer): string | undefined {
  return BINARY_TYPES.find(({ matches }) => matches(bytes))?.mimeType;
}

export const isPdf = ({ mimeType }: Attachment) => mimeType === PDF;
export const isImage = ({ mimeType }: Attachment) => mimeType.startsWith("image/");

/** Whether the model gets it along with the message. It opens the others when it needs them. */
export function isShown(file: Attachment): boolean {
  return isImage(file) || (!isPdf(file) && file.size <= MAX_SHOWN_BYTES);
}

/**
 * Keeps what the user has attached: each content once, in a folder that its checksum names, however
 * many conversations have it.
 */
export class Attachments {
  readonly #directory: string;
  readonly #path: string;
  readonly #files: Map<string, Attachment[]>;

  constructor(home: string) {
    this.#directory = join(home, "attachments");
    this.#path = join(home, "attachments.json");
    this.#files = new Map(Object.entries(JSON.parse(readIfExists(this.#path) ?? "{}")));
    mkdirSync(this.#directory, { recursive: true });
    this.#tidy();
  }

  /** The files of a conversation, oldest first */
  of(chatId: string): Attachment[] {
    return this.#files.get(chatId) ?? [];
  }

  /** Throws if the conversation has no file of this name. */
  get(chatId: string, name: string): Attachment {
    const files = this.of(chatId);
    const found = files.find((file) => file.name === name);
    if (found) return found;
    const names = files.map(({ name }) => name).join(", ");
    throw new Error(`No file "${name}" is attached here. ${names ? `There are: ${names}` : "There are none"}`);
  }

  pathOf({ place }: Attachment): string {
    return join(this.#directory, place);
  }

  /** The folders that the files of a conversation are in. No other conversation's are among them. */
  foldersOf(chatId: string): string[] {
    return [...new Set(this.of(chatId).map((file) => dirname(this.pathOf(file))))];
  }

  /** How many bytes the files of some conversations take. They keep the same content once. */
  sizeOf(chatIds: string[]): number {
    const sizes = new Map(chatIds.flatMap((id) => this.of(id)).map(({ place, size }) => [place, size]));
    return [...sizes.values()].reduce((sum, size) => sum + size, 0);
  }

  read(file: Attachment): Buffer {
    return readFileSync(this.pathOf(file));
  }

  /** Adds what the user has sent to a conversation. */
  keep(chatId: string, uploads: Upload[]): Attachment[] {
    const attachedAt = new Date().toISOString();
    const files = uploads.map(({ name, mimeType, bytes }) => {
      return { name, mimeType, size: bytes.length, place: this.#store(name, bytes), from: chatId, attachedAt };
    });
    return this.share(chatId, files);
  }

  /** Gives a conversation files that another one has. Some may get another name in it. */
  share(chatId: string, files: Attachment[]): Attachment[] {
    if (files.length === 0) return [];
    const all = [...this.of(chatId)];
    const shared = files.map((file) => {
      const same = all.find(({ name, place }) => name === file.name && place === file.place);
      if (same) return same;
      const added = { ...file, name: freeName(file.name, all) };
      all.push(added);
      return added;
    });
    this.#files.set(chatId, all);
    this.#save();
    return shared;
  }

  /** Lets a conversation open a file of another one. If it has the same, that keeps its name. */
  take(chatId: string, file: Attachment): Attachment {
    return this.of(chatId).find(({ place }) => place === file.place) ?? this.share(chatId, [file])[0]!;
  }

  /** What the conversations of a project have for each other: each content once, newest first */
  among(chatIds: string[]): SentFile[] {
    const files = chatIds
      .flatMap((chatId) => this.#openOf(chatId).map((file) => ({ ...file, chatId, attachedAt: this.#timeOf(file) })))
      // Where the user has attached it comes before those who got it from there.
      .sort((a, b) => b.attachedAt.localeCompare(a.attachedAt) || Number(isPassedOn(a)) - Number(isPassedOn(b)));
    return files
      .filter(({ place }, index) => files.findIndex((each) => each.place === place) === index)
      .map(({ chatId, attachedAt, ...file }) => {
        const { name, size, place } = file;
        return { file: `${ATTACHED}${shortOf(place)}/${name}`, size, isImage: isImage(file), attachedAt, chatId };
      });
  }

  /** Finds one of these. `file` is how the list names it. */
  find(chatIds: string[], file: string): Attachment | undefined {
    const [, wanted] = file.split("/");
    return chatIds.flatMap((id) => this.#openOf(id)).find(({ place }) => shortOf(place) === wanted);
  }

  /** What other conversations may have of one */
  #openOf(chatId: string): Attachment[] {
    return this.of(chatId).filter(({ name }) => !isSecretFile(name));
  }

  #timeOf(file: Attachment): string {
    return file.attachedAt ?? statSync(this.pathOf(file)).mtime.toISOString();
  }

  forget(chatId: string): void {
    if (!this.#files.delete(chatId)) return;
    this.#save();
    this.#tidy();
  }

  #store(name: string, bytes: Buffer): string {
    const folder = createHash("sha256").update(bytes).digest("hex").slice(0, PLACE_LENGTH);
    const directory = join(this.#directory, folder);
    mkdirSync(directory, { recursive: true });
    // The name of a file is the business of each conversation, so it isn't here.
    const known = readdirSync(directory)[0];
    if (known !== undefined) return `${folder}/${known}`;
    const file = `file${BINARY_TYPES.find(({ matches }) => matches(bytes))?.ending ?? endingOf(name)}`;
    writeFileSync(join(directory, file), bytes);
    return `${folder}/${file}`;
  }

  #save(): void {
    writeJson(this.#path, Object.fromEntries(this.#files));
  }

  /** Deletes what no conversation has any more. */
  #tidy(): void {
    const used = new Set([...this.#files.values()].flat().map(({ place }) => dirname(place)));
    for (const folder of readdirSync(this.#directory)) {
      if (used.has(folder)) continue;
      try {
        rmSync(join(this.#directory, folder), { recursive: true, force: true });
      } catch {
        // Windows keeps a file that a program still reads. The next start deletes it.
      }
    }
  }
}

const shortOf = (place: string) => place.slice(0, SHORT_LENGTH);

const isPassedOn = ({ from, chatId }: { from?: string; chatId: string }) => from !== undefined && from !== chatId;

/** Commands and people tell the kind of a file by it. */
function endingOf(name: string): string {
  const ending = extname(name).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(ending) ? ending : ".txt";
}

/** What is pasted often has the same name, such as image.png. */
function freeName(name: string, files: Attachment[]): string {
  const isFree = (wanted: string) => files.every((file) => file.name !== wanted);
  if (isFree(name)) return name;
  const ending = extname(name);
  const start = name.slice(0, name.length - ending.length);
  for (let number = 2; ; number++) {
    const next = `${start} (${number})${ending}`;
    if (isFree(next)) return next;
  }
}
