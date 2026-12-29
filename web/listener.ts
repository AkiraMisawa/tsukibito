import { FRAME_SECONDS } from "../shared/volume.ts";

// Runs where the browser works on sound, and hands on what the microphone hears.

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class Listener extends AudioWorkletProcessor {
  readonly #frame = new Float32Array(Math.round(sampleRate * FRAME_SECONDS));
  #length = 0;

  process([[samples = []] = []]: Iterable<number>[][]): boolean {
    for (const sample of samples) {
      this.#frame[this.#length++] = sample;
      if (this.#length < this.#frame.length) continue;
      this.port.postMessage(this.#frame);
      this.#length = 0;
    }
    return true;
  }
}

registerProcessor("listener", Listener);
