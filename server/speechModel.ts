import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { UserError } from "./errors.ts";

/** What turns speech into text on this computer. Its checksum makes sure that a mirror has the same file. */
export const SPEECH_MODEL = {
  repository: "handy-computer/Qwen3-ASR-1.7B-gguf",
  revision: "0e0a596e3959c3f3f2ab7d443a5b6f0f4a4bba6f",
  file: "Qwen3-ASR-1.7B-Q4_K_M.gguf",
  size: 1_319_830_496,
  sha256: "b7afe3674f653fa84f712ed2440353c6e7cf7f93697fef76b05a26538b24844e",
};

type Options = {
  signal: AbortSignal;
  /** Gets how many bytes are there */
  onProgress: (loaded: number) => void;
  env?: NodeJS.ProcessEnv;
};

export const isAddress = (source: string) => /^https?:\/\//i.test(source);

/** Whether the whole model is there. A file gets this name only once it was checked. */
export function isComplete(path: string): boolean {
  return sizeOf(path) === SPEECH_MODEL.size;
}

/**
 * Gets the model from an address like that of Hugging Face, or from a folder. What an earlier try has
 * left is used.
 */
export async function fetchSpeechModel(source: string, target: string, options: Options): Promise<void> {
  const { signal, onProgress } = options;
  const { file, size, sha256 } = SPEECH_MODEL;
  const part = `${target}.part`;
  mkdirSync(dirname(target), { recursive: true });

  let hash = createHash("sha256");
  let loaded = 0;
  const note = (chunk: Uint8Array) => {
    hash.update(chunk);
    loaded += chunk.length;
    onProgress(loaded);
  };
  if (sizeOf(part) > size) rmSync(part);
  if (sizeOf(part) > 0) for await (const chunk of createReadStream(part, { signal })) note(chunk);
  if (loaded < size) {
    const { body, start } = isAddress(source) ? await download(source, loaded, options) : open(source, loaded);
    if (start === 0) [hash, loaded] = [createHash("sha256"), 0];
    const noted = async function* (chunks: AsyncIterable<Uint8Array>) {
      for await (const chunk of chunks) {
        note(chunk);
        yield chunk;
      }
    };
    await pipeline(body, noted, createWriteStream(part, { flags: start === 0 ? "w" : "a" }), { signal });
  }
  if (loaded !== size || hash.digest("hex") !== sha256) {
    rmSync(part);
    throw new UserError("speech-model-wrong", file);
  }
  renameSync(part, target);
}

/** Asks for the part that is missing. Servers that can't do that send everything. */
async function download(source: string, loaded: number, { signal, env = process.env }: Options) {
  const { repository, revision, file } = SPEECH_MODEL;
  const address = `${source.replace(/\/+$/, "")}/${repository}/resolve/${revision}/${file}`;
  const headers = {
    ...(loaded > 0 && { range: `bytes=${loaded}-` }),
    // The name that the tools of Hugging Face use, too. It isn't sent on to another server.
    ...(env.HF_TOKEN && { authorization: `Bearer ${env.HF_TOKEN}` }),
  };
  const response = await fetch(address, { headers, signal });
  if (!response.ok) throw new UserError("speech-model-missing", `${address} (${response.status})`);
  return { body: response.body!, start: response.status === 206 ? loaded : 0 };
}

function open(folder: string, start: number) {
  const path = join(folder, SPEECH_MODEL.file);
  if (!existsSync(path)) throw new UserError("speech-model-missing", path);
  return { body: createReadStream(path, { start }), start };
}

function sizeOf(path: string): number {
  return statSync(path, { throwIfNoEntry: false })?.size ?? 0;
}
