import { fork, type ChildProcess } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Language } from "../shared/locales/index.ts";
import type { Problem } from "../shared/problems.ts";
import type { SpeechView } from "../shared/speech.ts";
import { transcribeWithAzure } from "./azureSpeech.ts";
import { defaultModelSource, type Config } from "./config.ts";
import { toProblem, UserError } from "./errors.ts";
import { removeFolder, resolvePath } from "./files.ts";
import { hasVoice, readSound } from "./sound.ts";
import { fetchSpeechModel, isAddress, isComplete, SPEECH_MODEL } from "./speechModel.ts";
import type { SpeechAnswer, SpeechOrder } from "./speechProcess.ts";

const PROGRAM = fileURLToPath(new URL("speechProcess.ts", import.meta.url));
/** Loading the model takes seconds, and it needs more than 1 GB of memory. So it stays for a while. */
const UNUSED_LIMIT_MS = 5 * 60_000;

type Download = { loaded: number; abort: AbortController; end: Promise<void> };
type Waiting = PromiseWithResolvers<string>;

/** Turns speech into text, on this computer or with Azure OpenAI. */
export class Speech {
  readonly #home: string;
  readonly #config: () => Config;
  readonly #path: string;
  #download: Download | null = null;
  #problem: Problem | null = null;
  #process: ChildProcess | null = null;
  /** Who waits for a text, by the id of the order */
  readonly #waiting = new Map<number, Waiting>();
  #lastId = 0;
  #timer?: NodeJS.Timeout;

  constructor(home: string, config: () => Config) {
    this.#home = home;
    this.#config = config;
    this.#path = join(home, "speech", SPEECH_MODEL.file);
  }

  view(): SpeechView {
    const { size } = SPEECH_MODEL;
    const isReady = isComplete(this.#path);
    const loaded = isReady ? size : (this.#download?.loaded ?? 0);
    return {
      place: this.#config().voice.transcribe ?? null,
      source: this.#source,
      microphone: this.#config().voice.microphone ?? null,
      model: { state: isReady ? "ready" : this.#download ? "loading" : "none", loaded, size, problem: this.#problem },
    };
  }

  /** An address or the path of a folder */
  get #source(): string {
    const source = this.#config().voice.modelSource ?? defaultModelSource();
    return isAddress(source) ? source : resolvePath(source, this.#home);
  }

  /** Begins to fetch the model, unless it is there or on its way. */
  fetchModel(): void {
    if (this.#download || isComplete(this.#path)) return;
    const abort = new AbortController();
    const download: Download = { loaded: 0, abort, end: Promise.resolve() };
    const onProgress = (loaded: number) => void (download.loaded = loaded);
    this.#problem = null;
    this.#download = download;
    download.end = fetchSpeechModel(this.#source, this.#path, { signal: abort.signal, onProgress })
      .then(() => this.prepare())
      .catch((error: Error) => {
        if (!abort.signal.aborted) this.#problem = toFetchProblem(error);
      })
      .finally(() => (this.#download = null));
  }

  /** Stops fetching the model, and deletes what is there of it. */
  async deleteModel(): Promise<void> {
    await this.stop();
    this.#problem = null;
    await removeFolder(dirname(this.#path));
  }

  /**
   * Loads the model before there is a recording, so that the text comes sooner. The first time takes
   * longest: on a Mac, the library makes its programs for the graphics card then.
   */
  prepare(): void {
    if (this.#config().voice.transcribe === "here" && isComplete(this.#path)) this.#start();
  }

  /**
   * Returns null if nobody speaks in the recording. Only Azure OpenAI takes hints. The app is shown in
   * the given language.
   */
  async transcribe(recording: Uint8Array<ArrayBuffer>, hints: string[], shownIn?: Language): Promise<string | null> {
    const samples = readSound(recording);
    if (!hasVoice(samples)) return null;
    const { transcribe, language = shownIn } = this.#config().voice;
    if (transcribe === "azure") return transcribeWithAzure(this.#config(), recording, hints, language);
    if (transcribe !== "here" || !isComplete(this.#path)) throw new UserError("speech-not-ready", undefined, 409);
    const waiting = Promise.withResolvers<string>();
    const id = ++this.#lastId;
    this.#waiting.set(id, waiting);
    this.#start().send({ id, samples, language } satisfies SpeechOrder);
    return waiting.promise;
  }

  async stop(): Promise<void> {
    this.#download?.abort.abort();
    await this.#download?.end;
    this.#endProcess("stopped");
  }

  /** Returns the process with the model, and has it end when nobody has used it for a while. */
  #start(): ChildProcess {
    clearTimeout(this.#timer);
    const end = () => (this.#waiting.size > 0 ? this.#start() : this.#endProcess("unused"));
    this.#timer = setTimeout(end, UNUSED_LIMIT_MS).unref();
    if (this.#process) return this.#process;
    const started = fork(PROGRAM, [this.#path], { serialization: "advanced", stdio: ["ignore", "ignore", "inherit", "ipc"] });
    started.on("message", ({ id, text, problem }: SpeechAnswer) => {
      const waiting = this.#waiting.get(id);
      this.#waiting.delete(id);
      if (text === undefined) waiting?.reject(new UserError("speech-failed", problem));
      else waiting?.resolve(text);
    });
    const onEnd = (reason: string) => this.#process === started && this.#endProcess(reason);
    started.on("exit", (code, signal) => onEnd(signal ?? `exit code ${code}`));
    started.on("error", ({ message }) => onEnd(message));
    this.#process = started;
    return started;
  }

  #endProcess(reason: string): void {
    clearTimeout(this.#timer);
    this.#process?.kill();
    this.#process = null;
    for (const { reject } of this.#waiting.values()) reject(new UserError("speech-failed", reason));
    this.#waiting.clear();
  }
}

/** Whoever reads "fetch failed" doesn't know why. */
function toFetchProblem(error: Error): Problem {
  if (error instanceof UserError) return toProblem(error);
  const { cause } = error as { cause?: Error };
  return { code: "speech-model-not-fetched", detail: cause?.message ?? error.message };
}
