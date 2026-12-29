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

/** Finds the pauses in which a recording can be cut, so that the beginning becomes text while the user goes on. */
export class Pauses {
  #volumes: number[] = [];
  #hasVoice = false;
  /** For how many frames nobody has spoken */
  #quiet = 0;
  /** How many of the last frames belong to the next piece */
  length = 0;

  /** Takes the volume of the next frame. Returns whether to cut, and then half of the pause belongs to the next piece. */
  add(volume: number): boolean {
    this.#volumes = [...this.#volumes.slice(1 - MEMORY), volume];
    const isVoice = volume > mostSilence(this.#volumes);
    this.#hasVoice ||= isVoice;
    this.#quiet = isVoice ? 0 : this.#quiet + 1;
    this.length++;
    if (!this.#hasVoice) this.length = Math.min(this.length, LEAD);
    if (!this.#hasVoice || this.#quiet < PAUSE || this.length < SHORTEST) return false;
    this.#hasVoice = false;
    this.length = PAUSE / 2;
    return true;
  }
}

/** Collects the frames of a recording, and cuts it where the user pauses. */
export class Pieces {
  readonly #pauses = new Pauses();
  #frames: Float32Array[] = [];

  /** Takes the next part of the recording, and returns the piece that ends with it, if there is one. */
  add(frame: Float32Array): Float32Array<ArrayBuffer> | null {
    this.#frames.push(frame);
    const isEnd = this.#pauses.add(volumeOf(frame));
    const before = this.#frames.splice(0, this.#frames.length - this.#pauses.length);
    return isEnd ? join(before) : null;
  }

  /** What isn't in a piece yet */
  rest = () => join(this.#frames);
}

function join(frames: Float32Array[]): Float32Array<ArrayBuffer> {
  // Nothing can decode an empty recording.
  const samples = new Float32Array(frames.reduce((sum, { length }) => sum + length, 0) || 1);
  let at = 0;
  for (const frame of frames) {
    samples.set(frame, at);
    at += frame.length;
  }
  return samples;
}
