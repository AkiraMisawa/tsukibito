import { FRAME_SECONDS, volumeOf } from "../shared/volume.ts";
import { Level, type Hearing, type OnPiece } from "./hearing.ts";
import { Pauses } from "./pieces.ts";

/** Safari can't read a file that ends right after it began. */
const SHORTEST_MS = 200;

/**
 * Has the browser write files, and begins a new one where the user pauses. For Safari and Firefox, which
 * don't hand on the sound itself. The volume comes from an `AudioContext`, which sometimes stands still:
 * then a pause is missed, but no word.
 */
export function hearFiles(stream: MediaStream, onPiece: OnPiece): Hearing {
  const level = new Level();
  const pauses = new Pauses();
  const context = new AudioContext();
  const analyser = new AnalyserNode(context, { fftSize: 1024 });
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let file = begin(stream);
  let time = 0;
  const timer = setInterval(() => {
    if (context.currentTime === time) return;
    time = context.currentTime;
    analyser.getFloatTimeDomainData(samples);
    level.hear(samples);
    if (!pauses.add(volumeOf(samples))) return;
    const piece = file;
    file = begin(stream);
    onPiece(piece.end());
  }, FRAME_SECONDS * 1000);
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
