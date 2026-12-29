import { fork, type ChildProcess } from "node:child_process";
import { basename, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Problem } from "../shared/problems.ts";
import { UserError } from "./errors.ts";

const PROGRAM = fileURLToPath(new URL("folderProcess.ts", import.meta.url));
/** How long a folder may take to answer. Less than the time between two checks of automatic work */
const PATIENCE_MS = 20_000;
const WILDCARD = /[*?[\]{}]/;

/** Size and time of files by path */
export type Stamps = Record<string, string>;
export type FolderOrder = { id: number; path: string };
export type FolderAnswer = { id: number; files?: Stamps; problem?: Problem };

/**
 * Lists files, also in folders on a network. Without a connection, such a folder may never answer, and
 * Node reads files on four threads only: a few of these looks would hold up everything that the app
 * reads and writes. So they are made in a process that the app can end.
 */
export class Folders {
  #process: ChildProcess | null = null;
  /** Fulfilled once the process that was ended last is gone */
  #gone: Promise<unknown> = Promise.resolve();
  /** Whether the process has a look that doesn't end */
  #hangs = false;
  /** Who waits for an answer, by the id of the order */
  readonly #waiting = new Map<number, (answer: FolderAnswer) => void>();
  #lastId = 0;

  /** The files that match a path in which * and ** stand for what changes */
  async list(path: string): Promise<Stamps> {
    const id = ++this.#lastId;
    const { promise, resolve } = Promise.withResolvers<FolderAnswer | null>();
    this.#waiting.set(id, resolve);
    const patience = setTimeout(() => resolve(null), PATIENCE_MS).unref();
    // A system may be unable to end a process that hangs. Another one beside it would hang as well.
    void this.#gone.then(() => this.#waiting.has(id) && this.#start().send({ id, path } satisfies FolderOrder));
    const given = await promise;
    clearTimeout(patience);
    this.#waiting.delete(id);
    if (!given) this.#hangs = true;
    if (this.#hangs && this.#waiting.size === 0) this.#end();
    if (!given) throw new UserError("trigger-folder-silent", splitPath(path).folder);
    if (given.problem) throw new UserError(given.problem.code, given.problem.detail);
    return given.files!;
  }

  stop(): void {
    this.#waiting.clear();
    this.#end();
  }

  #end(): void {
    const ended = this.#process;
    this.#process = null;
    this.#hangs = false;
    if (!ended) return;
    this.#gone = new Promise((resolve) => ended.once("exit", resolve));
    ended.kill("SIGKILL");
  }

  #start(): ChildProcess {
    if (this.#process) return this.#process;
    // More threads than usual, so that several silent folders leave some for the others.
    const env = { ...process.env, UV_THREADPOOL_SIZE: "64" };
    const started = fork(PROGRAM, { env, stdio: ["ignore", "ignore", "inherit", "ipc"] });
    started.on("message", (answer: FolderAnswer) => this.#waiting.get(answer.id)?.(answer));
    started.on("exit", () => this.#process === started && (this.#process = null));
    started.on("error", ({ message: detail }) => {
      for (const [id, answer] of this.#waiting) answer({ id, problem: { code: "unexpected", detail } });
    });
    this.#process = started;
    return started;
  }
}

/** Splits a path in front of the first part with a wildcard, or in front of the name. */
export function splitPath(path: string): { folder: string; pattern: string } {
  const parts = path.split(sep === "\\" ? /[\\/]/ : "/");
  const index = parts.findIndex((part) => WILDCARD.test(part));
  if (index === -1) return { folder: dirname(path), pattern: basename(path) };
  // The empty string is the first part of an absolute path.
  return { folder: parts.slice(0, index).join(sep) || sep, pattern: parts.slice(index).join("/") };
}
