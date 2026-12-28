import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { onTestFinished, vi } from "vitest";
import { SPEECH_MODEL } from "../server/speechModel.ts";
import { SAMPLE_RATE } from "../shared/speech.ts";
import type { FakeSpeech } from "./fake-transcribe.ts";
import { home } from "./harness.ts";

/**
 * What the real library may use in tests, as TRANSCRIBE_BACKENDS. Before it does anything on a Mac, it
 * makes its programs for the graphics card, which takes the Macs of GitHub more than 20 seconds.
 */
export const QUICK_BACKEND = "cpu";

/** Lets the process for speech run with a fake in place of the library, and returns its model. */
export function fakeSpeechModel(speech: FakeSpeech): Buffer {
  const program = pathToFileURL(join(import.meta.dirname, "fake-transcribe.ts"));
  vi.stubEnv("NODE_OPTIONS", `${process.env.NODE_OPTIONS ?? ""} --import ${program}`);
  return expectModel(Buffer.from(JSON.stringify(speech)));
}

/** Takes something small for the model until the test ends. */
export function expectModel(content: Buffer): Buffer {
  const usual = { ...SPEECH_MODEL };
  const sha256 = createHash("sha256").update(content).digest("hex");
  Object.assign(SPEECH_MODEL, { size: content.length, sha256 });
  onTestFinished(() => void Object.assign(SPEECH_MODEL, usual));
  return content;
}

/** What the fake was given with each recording */
export function given(): { vocabulary?: string[]; language?: string }[] {
  const path = join(home, "speech", `${SPEECH_MODEL.file}.given`);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line));
}

type Hub = {
  /** What the next answers wait for after half of the file */
  until?: Promise<void>;
  /** Whether the next answer breaks off after half of the file */
  breaks?: boolean;
  /** Whether it can send a part of the file only */
  ranges?: boolean;
};

/** Pretends to be Hugging Face or a mirror of it. */
export async function startFakeHub(content: Buffer, hub: Hub = {}) {
  const requests: { url: string; headers: IncomingHttpHeaders }[] = [];
  const server = createServer(async ({ url, headers }, response) => {
    requests.push({ url: url!, headers });
    if (!url!.endsWith(SPEECH_MODEL.file)) return void response.writeHead(404).end();
    const start = hub.ranges === false ? 0 : Number(/^bytes=(\d+)-$/.exec(headers.range ?? "")?.[1] ?? 0);
    const rest = content.subarray(start);
    response.writeHead(start > 0 ? 206 : 200, { "content-length": rest.length });
    const half = rest.length >> 1;
    response.write(rest.subarray(0, half));
    await hub.until;
    if (hub.breaks) response.destroy();
    else response.end(rest.subarray(half));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return { requests, hub, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/** A recording as the screen sends it. `volume` is for a time in seconds, from -1 to 1. */
export function recording(volume: (time: number) => number, seconds = 2): Buffer<ArrayBuffer> {
  const samples = Math.round(seconds * SAMPLE_RATE);
  const wav = Buffer.alloc(44 + 2 * samples);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + 2 * samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(2 * SAMPLE_RATE, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(2 * samples, 40);
  for (let at = 0; at < samples; at++) {
    wav.writeInt16LE(Math.round(volume(at / SAMPLE_RATE) * 0x7fff), 44 + 2 * at);
  }
  return wav;
}

/** Sounds like syllables: a low tone with its overtones that comes and goes */
export const voice = (time: number) => {
  const tone = [1, 2, 3, 4].reduce((sum, times) => sum + Math.sin(2 * Math.PI * 150 * times * time) / times, 0);
  return 0.2 * tone * Math.max(0, Math.sin(2 * Math.PI * 3 * time));
};
