import { FRAME_SECONDS, volumeOf } from "../shared/volume.ts";
import { Level, type Hearing, type OnPiece } from "./hearing.ts";
import { Pauses } from "./pieces.ts";

/** Safari can't read a file that ends right after it began. */
const SHORTEST_MS = 200;
/** How often to look for a pause */
const LOOK_MS = 50;
/** The samples that can wait for the next look. That is over half a second, because a busy page looks late. */
const MOST_WAITING = 32_768;

/**
 * Has the browser write files, and begins a new one where the user pauses. For Safari and Firefox, which
 * don't hand on the sound itself. The volume comes from an `AudioContext`, which sometimes stands still:
 * then a pause is missed, but no word.
 */
export function hearFiles(stream: MediaStream, onPiece: OnPiece): Hearing {
  const level = new Level();
  const pauses = new Pauses();
  const context = new AudioContext();
  const analyser = new AnalyserNode(context, { fftSize: MOST_WAITING });
  context.createMediaStreamSource(stream).connect(analyser);
  const waiting = new Float32Array(MOST_WAITING);
  const frameLength = Math.round(context.sampleRate * FRAME_SECONDS);
  let file = begin(stream);
  let framesHeard = 0;
  const timer = setInterval(() => {
    const frames = Math.floor((context.currentTime * context.sampleRate) / frameLength);
    analyser.getFloatTimeDomainData(waiting);
    for (let start = MOST_WAITING - (frames - framesHeard) * frameLength; start < MOST_WAITING; start += frameLength) {
      if (start < 0) continue;
      const frame = waiting.subarray(start, start + frameLength);
      level.hear(frame);
      if (!pauses.add(volumeOf(frame))) continue;
      const piece = file;
      file = begin(stream);
      onPiece(piece.end());
    }
    framesHeard = frames;
  }, LOOK_MS);
  return {
    level,
    rest: () => {
      clearInterval(timer);
      return file.end();
    },
    stop: () => {
      clearInterval(timer);
      if (context.state !== "closed") void context.close();
    },
  };
}

function begin(stream: MediaStream) {
  const begins = performance.now();
  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  const isOver = new Promise((resolve) => recorder.addEventListener("stop", resolve));
  recorder.addEventListener("dataavailable", ({ data }) => parts.push(data));
  recorder.start();
  return {
    async end(): Promise<ArrayBuffer> {
      const missing = begins + SHORTEST_MS - performance.now();
      if (missing > 0) await new Promise((resolve) => setTimeout(resolve, missing));
      // It ends by itself when the microphone does.
      if (recorder.state !== "inactive") recorder.stop();
      await isOver;
      return new Blob(parts).arrayBuffer();
    },
  };
}
