import { SAMPLE_RATE } from "../shared/speech.ts";
import { FRAME_SECONDS, leastVoice, volumeOf } from "../shared/volume.ts";
import { UserError } from "./errors.ts";

const HEADER_BYTES = 44;
const FRAME = SAMPLE_RATE * FRAME_SECONDS;
/** Shorter than any word. A click is shorter still */
const SHORTEST_VOICE_FRAMES = 8;

/** The samples of a WAV file as the screen makes it: one channel with 16 bits. They are from -1 to 1. */
export function readSound(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameAt = (at: number) => Buffer.from(bytes.subarray(at, at + 4)).toString("latin1");
  const isKnown =
    bytes.length >= HEADER_BYTES &&
    nameAt(0) === "RIFF" &&
    nameAt(8) === "WAVE" &&
    nameAt(36) === "data" &&
    view.getUint16(22, true) === 1 &&
    view.getUint32(24, true) === SAMPLE_RATE &&
    view.getUint16(34, true) === 16;
  if (!isKnown) throw new UserError("bad-request");
  return Float32Array.from(
    { length: (bytes.length - HEADER_BYTES) >> 1 },
    (_, index) => view.getInt16(HEADER_BYTES + 2 * index, true) / 0x8000,
  );
}

/** Whether somebody speaks, judged by how the volume changes. */
export function hasVoice(samples: Float32Array): boolean {
  const volumes: number[] = [];
  for (let at = 0; at + FRAME <= samples.length; at += FRAME) volumes.push(volumeOf(samples.subarray(at, at + FRAME)));
  const least = leastVoice(volumes);
  return volumes.filter((volume) => volume > least).length >= SHORTEST_VOICE_FRAMES;
}
