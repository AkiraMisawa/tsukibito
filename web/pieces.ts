import { FRAME_SECONDS, mostSilence, volumeOf } from "../shared/volume.ts";

const inFrames = (seconds: number) => Math.round(seconds / FRAME_SECONDS);
/** Each piece ends with a full stop, so shorter ones tear more sentences apart. The model also needs some words to understand one by. */
const SHORTEST = inFrames(8);
/** Between two words it is shorter. */
const PAUSE = inFrames(0.6);
/** What stays of the silence before somebody speaks, because the first sound can be quiet */
const LEAD = inFrames(1);
/** How long the noise around is remembered */
const MEMORY = inFrames(30);

/** Cuts a recording where the user pauses, so that the beginning becomes text while they go on. */
export class Pieces {
  #frames: Float32Array[] = [];
  #volumes: number[] = [];
  #hasVoice = false;
  /** For how many frames nobody has spoken */
  #quiet = 0;

  /** Takes the next part of the recording, and returns the piece that ends with it, if there is one. */
  add(frame: Float32Array): Float32Array<ArrayBuffer> | null {
    const volume = volumeOf(frame);
    this.#frames.push(frame);
    this.#volumes = [...this.#volumes.slice(1 - MEMORY), volume];
    const isVoice = volume > mostSilence(this.#volumes);
    this.#hasVoice ||= isVoice;
    this.#quiet = isVoice ? 0 : this.#quiet + 1;
    if (!this.#hasVoice) this.#frames = this.#frames.slice(-LEAD);
    if (!this.#hasVoice || this.#quiet < PAUSE || this.#frames.length < SHORTEST) return null;
    const next = this.#frames.splice(-PAUSE / 2);
    const piece = this.rest();
    this.#frames = next;
    this.#hasVoice = false;
    return piece;
  }

  /** What isn't in a piece yet */
  rest(): Float32Array<ArrayBuffer> {
    // Nothing can decode an empty recording.
    const samples = new Float32Array(this.#frames.reduce((sum, { length }) => sum + length, 0) || 1);
    let at = 0;
    for (const frame of this.#frames) {
      samples.set(frame, at);
      at += frame.length;
    }
    return samples;
  }
}
