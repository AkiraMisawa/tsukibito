import { SAMPLE_RATE } from "../shared/speech.ts";

const HEADER_BYTES = 44;

export type Recording = {
  /** How loud it is right now, from 0 to 1 */
  level: () => number;
  /** Ends the recording and returns it as WAV. */
  finish: () => Promise<Blob>;
  discard: () => void;
};

/** Begins to record. The browser asks the user the first time. */
export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const wave = new Float32Array(analyser.fftSize);
  recorder.start();

  function release() {
    for (const track of stream.getTracks()) track.stop();
    if (context.state !== "closed") void context.close();
  }
  return {
    level: () => {
      analyser.getFloatTimeDomainData(wave);
      return Math.max(...wave.map(Math.abs));
    },
    finish: async () => {
      const { promise, resolve } = Promise.withResolvers<unknown>();
      recorder.onstop = resolve;
      recorder.stop();
      await promise;
      release();
      return toWav(await new Blob(chunks).arrayBuffer());
    },
    discard: () => {
      recorder.stop();
      release();
    },
  };
}

/** Browsers record in different formats. This is one that everything can read. */
async function toWav(recorded: ArrayBuffer): Promise<Blob> {
  const audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(recorded);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
  const samples = Int16Array.from({ length: audio.length }, (_, at) => {
    const sum = channels.reduce((sum, channel) => sum + channel[at]!, 0);
    return Math.max(-1, Math.min(1, sum / channels.length)) * 0x7fff;
  });

  const header = new DataView(new ArrayBuffer(HEADER_BYTES));
  const name = (at: number, text: string) =>
    [...text].forEach((letter, index) => header.setUint8(at + index, letter.charCodeAt(0)));
  name(0, "RIFF");
  header.setUint32(4, HEADER_BYTES - 8 + samples.byteLength, true);
  name(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, SAMPLE_RATE, true);
  header.setUint32(28, SAMPLE_RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  name(36, "data");
  header.setUint32(40, samples.byteLength, true);
  return new Blob([header, samples], { type: "audio/wav" });
}
