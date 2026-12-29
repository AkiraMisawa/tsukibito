import { SAMPLE_RATE } from "../shared/speech.ts";
import { FRAME_SECONDS } from "../shared/volume.ts";
import { atMost, Level, type Hearing, type OnPiece } from "./hearing.ts";
import { Pieces } from "./pieces.ts";
import { toWav } from "./wav.ts";

/** TypeScript knows it only for pictures. Chrome also has it for sound, Safari and Firefox don't. */
declare const MediaStreamTrackProcessor: new (init: { track: MediaStreamTrack; maxBufferSize: number }) => {
  readable: ReadableStream<AudioData>;
};

/** How many parts of 10 ms may wait while the page is busy. The browser throws away what is more, and usually keeps 10. */
const MOST_WAITING = 1000;
/** A microphone that was pulled out gives nothing more. */
const LONGEST_END_MS = 1000;

type Frame = {
  samples: Float32Array;
  rate: number;
  /** When the microphone heard it, in milliseconds on a clock of its own */
  time: number;
};

export const canHearFrames = () => "MediaStreamTrackProcessor" in window;

/** Hears each sound as it comes, and cuts it here. */
export function hearFrames(stream: MediaStream, onPiece: OnPiece): Hearing {
  const level = new Level();
  const pieces = new Pieces();
  let rate = SAMPLE_RATE;
  /** When the user has ended it. What they said before that may still be on its way, above all if the page is busy. */
  let end = Infinity;
  async function hear() {
    let delay = Infinity;
    for await (const frame of framesOf(stream.getAudioTracks()[0]!)) {
      rate = frame.rate;
      level.hear(frame.samples);
      const piece = pieces.add(frame.samples);
      if (piece) onPiece(toWav(piece, rate));
      delay = Math.min(delay, performance.now() - frame.time);
      if (frame.time + delay >= end) return;
    }
  }
  const heard = hear();
  return {
    level,
    rest: async () => {
      end = performance.now();
      await atMost(LONGEST_END_MS, heard);
      return toWav(pieces.rest(), rate);
    },
    stop: () => {},
  };
}

/**
 * What a microphone hears until it is stopped. An `AudioContext` would give that, too, but it works at the
 * pace of the loudspeaker: on a Mac it often stood still when one recording followed another.
 */
async function* framesOf(track: MediaStreamTrack): AsyncGenerator<Frame> {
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
