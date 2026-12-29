import { randomBytes, randomUUID, scrypt } from "node:crypto";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { FileChange, Question } from "../shared/chat.ts";
import type { KeptSecret } from "../shared/secrets.ts";
import type { Config } from "./config.ts";
import { readIfExists, writeText } from "./files.ts";
import type { Action } from "./permissions.ts";
import { addedText } from "./personalText.ts";
import { secretVariables } from "./sandbox.ts";
import { findSecrets, isRandom, isSecretFile, isStandIn, replaceSecrets, type Found } from "./secretText.ts";

/** What the model gets instead of a secret */
export const MARK = "[hidden secret]";
/** How many the list has. Those that the user has called harmless stay beyond that */
const MOST_LISTED = 200;
/** Shorter values of variables could be parts of any text. */
const SHORTEST_VALUE = 8;
const ORDINARY_WORD = /^(?:true|false|(?:en|dis)abled|required|optional|default|development|production)$/i;
/** Parts of a request to a model that aren't text, or that the model checks to be unchanged */
const NO_TEXT = new Set(["signature", "encrypted_content", "thinking", "type", "id", "call_id", "tool_use_id"]);
/** What the model has written itself in the APIs of OpenAI, besides messages */
const BY_MODEL = new Set(["function_call", "custom_tool_call", "reasoning"]);
const DATA_ADDRESS = /^data:text\/[^,]*;base64,/;

const hash = promisify<string, string, number, { N: number }, Buffer>(scrypt);

/** `hash` tells whether it is the same secret again, without saying it. */
type Saved = KeptSecret & { hash: string };
type About = Pick<KeptSecret, "chatId" | "kind" | "how" | "place">;

/** A text inside of a request */
type Part = { text: string; found: Found[]; replace: (text: string) => void };

/** Keeps secrets from the models and from others, and lists what it has kept. */
export class SecretGuard {
  readonly #path: string;
  readonly #known: ReadonlyMap<string, string>;
  readonly #saved: { salt: string; kept: Saved[] };
  readonly #hashes = new Map<string, Promise<string>>();
  readonly #onKept: (chatId: string) => void;

  /** `onKept` is called when a conversation has one more in the list. */
  constructor(home: string, config: Config, onKept: (chatId: string) => void) {
    this.#path = join(home, "secrets.json");
    this.#known = knownSecrets(config);
    this.#saved = JSON.parse(readIfExists(this.#path) ?? "null") ?? {
      salt: randomBytes(16).toString("hex"),
      kept: [],
    };
    this.#onKept = onKept;
  }

  /** Newest first. With an id, only those of one conversation. */
  list(chatId?: string): KeptSecret[] {
    return this.#saved.kept
      .filter((kept) => chatId === undefined || kept.chatId === chatId)
      .map(({ hash: _, ...kept }) => kept)
      .reverse();
  }

  /** Only the user may call this. Returns false if there is no such entry. */
  setHarmless(id: string, harmless: boolean): boolean {
    const secret = this.#saved.kept.find((kept) => kept.id === id)?.hash;
    if (!secret) return false;
    for (const kept of this.#saved.kept) if (kept.hash === secret) kept.harmless = harmless;
    this.#write();
    return true;
  }

  /** Called when a conversation is deleted. What the user has said about its secrets stays. */
  forget(chatId: string): void {
    const others = this.#saved.kept.filter((kept) => kept.chatId !== chatId || kept.harmless);
    if (others.length === this.#saved.kept.length) return;
    this.#saved.kept = others;
    this.#write();
  }

  /**
   * Hides the secrets in a request to a model, which holds the whole conversation as JSON. The same
   * request always gives the same, because models refuse a conversation that has changed.
   */
  async hide(chatId: string | null, request: string): Promise<string> {
    const parts: Part[] = [];
    const root = { request: parse(request) };
    const own = new Set<string>();
    this.#collect(root, "request", false, parts, own);
    const found = parts.flatMap((part) => part.found).filter(({ value }) => !own.has(value));
    const secrets = await this.#onlySecrets(found, { chatId, how: "hidden" });
    if (secrets.size === 0) return request;
    for (const { text, found, replace } of parts) {
      const hidden = found.filter(({ value }) => secrets.has(value));
      if (hidden.length > 0) replace(replaceSecrets(text, hidden, MARK));
    }
    return typeof root.request === "string" ? root.request : JSON.stringify(root.request);
  }

  /**
   * Throws the reason if the model may not do something because of secrets: opening a file that
   * usually holds nothing else, or writing down the mark, which would replace the secret itself.
   */
  async checkAction(chatId: string, action: Action, directory: string | null): Promise<void> {
    if (action.kind === "read") {
      const path = resolve(directory ?? "", action.path);
      const target = realPath(path);
      if (!isSecretFile(path) && !isSecretFile(target)) return;
      const isKept = await this.#keep(target, { chatId, kind: "file", how: "unread", place: path });
      if (isKept) throw new Error(UNREAD);
    }
    if (action.kind === "write") refuseMark(newIn(action.content));
  }

  /** Throws what to do instead if there is a secret in what the user would be asked to allow. */
  async checkQuestion(chatId: string, question: Question): Promise<void> {
    const leaving = describe(question);
    if (leaving) await this.checkLeaving(chatId, leaving.place, [leaving.text]);
  }

  /** The same for texts and files that would go to others */
  async checkLeaving(chatId: string, place: string, texts: string[], files: FileChange[] = []): Promise<void> {
    const held = [
      await this.#isIn(texts.join("\n"), chatId, place),
      ...(await Promise.all(files.map((file) => this.holdsSecret(file, chatId, place)))),
    ];
    if (held.includes(true)) throw new Error(STOPPED);
  }

  /** Whether a file that would go to others is there for secrets, or gets one with this change */
  async holdsSecret({ path, content }: FileChange, chatId: string | null, place: string): Promise<boolean> {
    if (content?.startsWith("deleted file")) return false;
    const isKept =
      isSecretFile(path) && (await this.#keep(path, { chatId, kind: "file", how: "stopped", place }));
    return isKept || this.#isIn(`${path}\n${addedText(content ?? "")}`, chatId, place);
  }

  /** For the title of a conversation in the list, which can be what the user has written */
  withoutSecrets(text: string): string {
    return replaceSecrets(text, findSecrets(text, this.#known), "…");
  }

  /** Whether there is a secret in what would go to `place` */
  async #isIn(text: string, chatId: string | null, place: string): Promise<boolean> {
    const found = findSecrets(text, this.#known);
    const secrets = await this.#onlySecrets(found, { chatId, how: "stopped" }, place);
    return secrets.size > 0;
  }

  /** Finds the texts in a request, and the secrets in them. `own` gets those that the model wrote. */
  #collect(holder: Record<string, unknown>, key: string, byModel: boolean, parts: Part[], own: Set<string>): void {
    const value = holder[key];
    if (typeof value === "string") {
      const part = toPart(value, (text) => (holder[key] = text), holder.media_type);
      if (!part) return;
      const found = findSecrets(part.text, this.#known);
      if (byModel) for (const { value } of found) own.add(value);
      else if (found.length > 0) parts.push({ ...part, found });
    } else if (typeof value === "object" && value !== null) {
      const { role, type } = value as { role?: unknown; type?: unknown };
      const isOwn = byModel || role === "assistant" || BY_MODEL.has(String(type));
      for (const name of Object.keys(value)) {
        if (!NO_TEXT.has(name)) this.#collect(value as Record<string, unknown>, name, isOwn, parts, own);
      }
    }
  }

  /** Lists what was found, and returns the values without those that the user has called harmless. */
  async #onlySecrets(
    found: Found[],
    about: Pick<About, "chatId" | "how">,
    place?: string,
  ): Promise<Set<string>> {
    const known = new Map(found.map((one) => [one.value, one]));
    await Promise.all([...known.keys()].map((value) => this.#hashOf(value)));
    const secrets = new Set<string>();
    // One after the other, so that the list has them in the order of the text.
    for (const { value, kind, name } of known.values()) {
      if (await this.#keep(value, { ...about, kind, place: place ?? name })) secrets.add(value);
    }
    return secrets;
  }

  /** Lists a secret once per conversation. Returns false if the user has called it harmless. */
  async #keep(secret: string, about: About): Promise<boolean> {
    const hash = await this.#hashOf(secret);
    const same = this.#saved.kept.filter((kept) => kept.hash === hash);
    if (same.some(({ harmless }) => harmless)) return false;
    const { chatId, how } = about;
    if (same.some((kept) => kept.chatId === chatId && kept.how === how)) return true;
    this.#saved.kept.push({ id: randomUUID(), at: new Date().toISOString(), ...about, harmless: false, hash });
    const extra = this.#saved.kept.length - MOST_LISTED;
    this.#saved.kept = this.#saved.kept.filter(({ harmless }, index) => harmless || index >= extra);
    this.#write();
    if (chatId) this.#onKept(chatId);
    return true;
  }

  /** A slow one, so that nobody can find a short password by trying. The same value costs it once. */
  #hashOf(secret: string): Promise<string> {
    const known = this.#hashes.get(secret);
    if (known) return known;
    const hashed = hash(secret, this.#saved.salt, 32, { N: 2 ** 14 }).then((bytes) => bytes.toString("hex"));
    this.#hashes.set(secret, hashed);
    return hashed;
  }

  #write(): void {
    writeText(this.#path, `${JSON.stringify(this.#saved, null, 2)}\n`, true);
  }
}

/** Throws if a model would write down the mark, which would replace the secret itself. */
export function refuseMark(text: string): void {
  if (text.includes(MARK)) throw new Error(MARKED);
}

const UNREAD =
  "This file usually holds nothing but passwords or keys, so the app doesn't open it. Ask the user for what else you need from it";
const MARKED = `${MARK} stands for a secret that you can't see. Change only the lines around it`;
const STOPPED =
  "The app has not done this, because it contains what looks like a password, key or token. Leave it out, or name an environment variable instead. Only the user can say in the settings that it is no secret.";

/** What would leave this computer or be kept for others, or null. The user sees commands as they are. */
function describe(question: Question): { place: string; text: string } | null {
  switch (question.kind) {
    case "page":
      return { place: question.site, text: `${question.url}\n${decode(question.url)}` };
    case "browser": {
      const typed = question.does?.map(({ text = "" }) => text) ?? [];
      return { place: question.site, text: [question.url, decode(question.url), ...typed].join("\n") };
    }
    case "tool":
      return { place: `${question.server} / ${question.tool}`, text: question.input };
    case "write":
      return { place: question.files.join(", "), text: newIn(question.content) };
    case "expert":
      return { place: question.name, text: question.content };
    case "trigger":
      return { place: question.name, text: JSON.stringify(question.trigger) };
    default:
      return null;
  }
}

/** What a write adds. Its content is the new file or a difference. */
const newIn = (content: string) => (content.startsWith("@@") ? addedText(content) : content);

function decode(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/** Values that are secret for sure, by their names in the environment and in the settings */
function knownSecrets({ azure, claude, mcpServers }: Config, env = process.env): Map<string, string> {
  const forServers = [...JSON.stringify(mcpServers).matchAll(/\$\{env:([^}]+)\}/g)].map(([, name]) => name!);
  const secret = new Set([...secretVariables(env), azure.apiKeyEnv, claude.apiKeyEnv]);
  const known = new Map<string, string>();
  for (const name of [...secret, ...forServers]) {
    const value = name && env[name];
    if (!name || !value || value.length < SHORTEST_VALUE) continue;
    // Servers also get other things from variables, such as the name of the user.
    const isSecret = secret.has(name) ? !isStandIn(value) && !ORDINARY_WORD.test(value) : isRandom(value);
    if (isSecret) known.set(value, name);
  }
  return known;
}

/** A text as it is, or one that is packed as Base64. null for pictures and other data */
function toPart(value: string, replace: Part["replace"], type: unknown): Omit<Part, "found"> | null {
  const address = DATA_ADDRESS.exec(value)?.[0];
  if (address === undefined && value.startsWith("data:")) return null;
  // Claude gets files as { type: "base64", media_type, data }.
  if (address === undefined && typeof type !== "string") return { text: value, replace };
  if (address === undefined && !String(type).startsWith("text/")) return null;
  const start = address ?? "";
  return {
    text: Buffer.from(value.slice(start.length), "base64").toString(),
    replace: (text) => replace(start + Buffer.from(text).toString("base64")),
  };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}
