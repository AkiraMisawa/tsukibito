import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { NoteRef, ReplyNotes } from "../shared/notes.ts";
import { ChatStore } from "./chatStore.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson } from "./files.ts";
import { titleOf } from "./notes.ts";

/** Every expert gets it with each request, so reading it says nothing. */
const INDEX = "knowledge/index.md";

/** A file that an expert has been allowed to write. `before` is null if there was none */
type Write = { file: string; before: string | null };
type Entry = ReplyNotes & {
  /** Who writes them, and what they were before. Set until the reply is complete */
  writing?: { expert: string; directory: string; files: Write[] };
};
/** What it takes to undo a reply */
type Change = { directory: string; files: (Write & { after: string | null })[] };

/** What was read and written of the knowledge of experts, by conversation and reply. No model is told of it. */
export class NoteLog {
  readonly #path: string;
  readonly #entries: Map<string, Entry[]>;
  readonly #changes: ChatStore<Change>;

  constructor(home: string) {
    this.#path = join(home, "notes.json");
    this.#entries = new Map(Object.entries(JSON.parse(readIfExists(this.#path) ?? "{}")));
    this.#changes = new ChatStore(join(home, "note-changes"));
  }

  /** undefined if there is nothing to tell */
  of(chatId: string): ReplyNotes[] | undefined {
    const told = (this.#entries.get(chatId) ?? [])
      .filter(({ used, learnt }) => used.length > 0 || learnt.length > 0)
      .map(({ writing: _, ...notes }) => notes);
    return told.length > 0 ? told : undefined;
  }

  /** Called when a model gets a file. */
  read(chatId: string, reply: number, { expert, directory, file }: Omit<NoteRef, "title"> & { directory: string }): void {
    const text = file === INDEX ? null : readIfExists(join(directory, file));
    const entry = this.#entry(chatId, reply);
    if (text === null || entry.used.some((one) => one.expert === expert && one.file === file)) return;
    entry.used.push({ expert, file, title: titleOf(file, text) });
    this.#save();
  }

  /** Called before an expert writes a file, which can still fail. */
  write(chatId: string, reply: number, { expert, directory, file }: Omit<NoteRef, "title"> & { directory: string }): void {
    const entry = this.#entry(chatId, reply);
    const { files } = (entry.writing ??= { expert, directory, files: [] });
    if (files.some((one) => one.file === file)) return;
    files.push({ file, before: readIfExists(join(directory, file)) });
    this.#save();
  }

  /** Finds out what replies have changed, once they are complete or cut off. */
  settle(chatId: string): void {
    for (const entry of this.#entries.get(chatId) ?? []) this.#settle(chatId, entry);
  }

  #settle(chatId: string, entry: Entry): void {
    if (!entry.writing) return;
    const { expert, directory, files } = entry.writing;
    delete entry.writing;
    const changed = files
      .map((write) => ({ ...write, after: readIfExists(join(directory, write.file)) }))
      .filter(({ before, after }) => before !== after);
    // A new file has its line in the index. The user wants to know of the file.
    const notes = changed.filter(({ file }) => file !== INDEX);
    entry.learnt = (notes.length > 0 ? notes : changed).map(({ file, before, after }) => ({
      ...{ expert, file, title: titleOf(file, after ?? before ?? "") },
    }));
    if (changed.length > 0) this.#changes.save(chatId, { directory, files: changed }, String(entry.reply));
    this.#save();
  }

  /** Puts back what a reply has changed. Throws if anything of it has changed since. */
  undo(chatId: string, reply: number): void {
    const entry = this.#entries.get(chatId)?.find((one) => one.reply === reply);
    const change = this.#changes.read(chatId, String(reply));
    if (!entry || entry.undone || !change) throw new UserError("bad-request");
    const { directory, files } = change;
    const changed = files.find(({ file, after }) => readIfExists(join(directory, file)) !== after);
    if (changed) throw new UserError("notes-changed", changed.file, 409);
    for (const { file, before } of files) {
      const path = join(directory, file);
      if (before === null) {
        rmSync(path);
        continue;
      }
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, before);
    }
    entry.undone = true;
    this.#save();
  }

  forget(chatId: string): void {
    this.#changes.delete(chatId);
    if (this.#entries.delete(chatId)) this.#save();
  }

  #entry(chatId: string, reply: number): Entry {
    const entries = this.#entries.get(chatId) ?? [];
    this.#entries.set(chatId, entries);
    const known = entries.find((one) => one.reply === reply);
    if (known) return known;
    const entry: Entry = { reply, used: [], learnt: [] };
    entries.push(entry);
    return entry;
  }

  #save(): void {
    writeJson(this.#path, Object.fromEntries(this.#entries));
  }
}
