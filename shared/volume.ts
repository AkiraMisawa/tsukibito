/** What the volume is measured over */
export const FRAME_SECONDS = 0.02;
/** Quieter than a whisper close to the microphone. 1 is the loudest sound */
const QUIETEST_VOICE = 0.006;
/** How much louder a voice is than what is always there */
const ABOVE_NOISE = 3;

export const volumeOf = (frame: Float32Array) =>
  Math.sqrt(frame.reduce((sum, sample) => sum + sample * sample, 0) / frame.length);

/** How loud a noise is at most, given how loud a recording was all the time. What is louder is a voice. */
export function noiseOf(volumes: number[]): number {
  // Between words it is as quiet as it gets.
  const quietest = volumes.toSorted((a, b) => a - b)[Math.floor(volumes.length / 10)] ?? 0;
  return Math.max(QUIETEST_VOICE, quietest * ABOVE_NOISE);
}
