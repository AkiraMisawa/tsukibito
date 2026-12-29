import { FRAME_SECONDS } from "../shared/volume.ts";

/** TypeScript knows it only for pictures. Chrome also has it for sound, Safari and Firefox don't. */
declare const MediaStreamTrackProcessor: new (init: { track: MediaStreamTrack; maxBufferSize: number }) => {
  readable: ReadableStream<AudioData>;
};

/** How many parts of 10 ms may wait while the page is busy. The browser throws away what is more, and usually keeps 10. */
const MOST_WAITING = 1000;

export type Frame = {
  samples: Float32Array;
  rate: number;
  /** When the microphone heard it, in milliseconds on a clock of its own */
  time: number;
};

export const canListen = () => "MediaStreamTrackProcessor" in window;

/**
 * What a microphone hears until it is stopped. An `AudioContext` would give that, too, but it works at the
 * pace of the loudspeaker: on a Mac it often stood still when one recording followed another.
 */
export async function* framesOf(track: MediaStreamTrack): AsyncGenerator<Frame> {
  let samples = new Float32Array();
  let length = 0;
  for await (const sound of new MediaStreamTrackProcessor({ track, maxBufferSize: MOST_WAITING }).readable) {
    const [rate, time] = [sound.sampleRate, sound.timestamp / 1000];
    for (const sample of mix(sound)) {
      if (length === 0) samples = new Float32Array(Math.round(rate * FRAME_SECONDS));
      samples[length++] = sample;
      if (length < samples.length) continue;
      yield { samples, rate, time };
      length = 0;
    }
  }
}

/** Some microphones speak on one channel only. */
function mix(sound: AudioData): Float32Array {
  const { numberOfChannels, numberOfFrames } = sound;
  const mixed = new Float32Array(numberOfFrames);
  const channel = new Float32Array(numberOfFrames);
  for (let planeIndex = 0; planeIndex < numberOfChannels; planeIndex++) {
    sound.copyTo(channel, { planeIndex, format: "f32-planar" });
    channel.forEach((sample, at) => (mixed[at]! += sample / numberOfChannels));
  }
  sound.close();
  return mixed;
}
