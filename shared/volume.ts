/** What the volume is measured over */
export const FRAME_SECONDS = 0.02;
/** Quieter than a whisper close to the microphone. 1 is the loudest sound */
const QUIETEST_VOICE = 0.006;
/** How much louder a voice is than what is always there */
const ABOVE_NOISE = 3;
/** How much louder a voice mostly is than its softest words */
const ABOVE_SOFTEST = 8;

export const volumeOf = (frame: Float32Array) =>
  Math.sqrt(frame.reduce((sum, sample) => sum + sample * sample, 0) / frame.length);

/** The volume that this share of all volumes is below */
const shareOf = (volumes: number[], share: number) =>
  volumes.toSorted((a, b) => a - b)[Math.floor(volumes.length * share)] ?? 0;
/** Between words it is as quiet as it gets. */
const loudestNoise = (volumes: number[]) => shareOf(volumes, 0.1) * ABOVE_NOISE;

/** What is louder is a voice for sure. A steady noise is none. */
export const leastVoice = (volumes: number[]) => Math.max(QUIETEST_VOICE, loudestNoise(volumes));

/** What is quieter is no voice for sure, not even a word that is said softly. */
export const mostSilence = (volumes: number[]) =>
  Math.max(QUIETEST_VOICE, Math.min(loudestNoise(volumes), shareOf(volumes, 0.9) / ABOVE_SOFTEST));
