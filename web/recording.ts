import { SAMPLE_RATE } from "../shared/speech.ts";
import listenerUrl from "./listener.ts?worker&url";
import { Pieces } from "./pieces.ts";

const HEADER_BYTES = 44;
/** A microphone that is switched off gives nothing but zeros. */
const LONGEST_START_MS = 3000;

/** What makes calls pleasant takes away parts of words that a model needs. A quiet voice is made louder. */
const UNFILTERED = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };

export type Recording = {
  /** The name of the microphone */
  microphone: string;
  /** The names of all that can be chosen */
  microphones: string[];
  /** How loud it was since the last call, from 0 to 1 */
  level: () => number;
  /** Ends the recording and returns its last piece. */
  finish: () => Promise<Blob>;
  discard: () => void;
};

/** The microphones of this computer. They have no names until the user has allowed their use. */
async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(({ kind, label }) => kind === "audioinput" && label !== "");
}

/** Whether it stands for another one, such as the one that the system uses */
const isAlias = ({ deviceId }: MediaDeviceInfo) => deviceId === "default" || deviceId === "communications";
/** A Mac offers the phone of its user, too. It rings when it is used, and it may lie far away. */
const isPhone = ({ label }: MediaDeviceInfo) => /iphone|ipad/i.test(label);

/** Returns undefined if the browser can decide. */
function pick(microphones: MediaDeviceInfo[], wanted: string | null): string | undefined {
  const named = microphones.find((each) => each.label === wanted && !isAlias(each));
  if (named) return named.deviceId;
  if (microphones.some(isPhone)) return microphones.find((each) => !isPhone(each))?.deviceId;
}

const stop = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());
const deviceOf = (stream: MediaStream) => stream.getAudioTracks()[0]!.getSettings().deviceId;

async function listen(wanted: string | null): Promise<MediaStream> {
  const open = (deviceId?: string) =>
    navigator.mediaDevices.getUserMedia({ audio: { ...UNFILTERED, ...(deviceId && { deviceId: { exact: deviceId } }) } });
  const known = await listMicrophones();
  if (known.length > 0) return open(pick(known, wanted));
  // The browser asks the user, and tells the names only after that.
  const stream = await open();
  const better = pick(await listMicrophones(), wanted);
  if (!better || better === deviceOf(stream)) return stream;
  stop(stream);
  return open(better);
}

/**
 * Begins to record with the microphone of the given name, if it is there. `onPiece` gets what was said
 * before a pause, as WAV.
 */
export async function record(wanted: string | null, onPiece: (piece: Promise<Blob>) => void): Promise<Recording> {
  const stream = await listen(wanted);
  const known = await listMicrophones();
  const used = known.find(({ deviceId }) => deviceId === deviceOf(stream));
  const microphones = known.filter((each) => !isAlias(each));
  const context = new AudioContext();
  function discard() {
    stop(stream);
    if (context.state !== "closed") void context.close();
  }
  try {
    await context.audioWorklet.addModule(listenerUrl);
  } catch (error) {
    discard();
    throw error;
  }
  const listener = new AudioWorkletNode(context, "listener", {
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: "explicit",
  });
  const pieces = new Pieces();
  let loudest = 0;
  const hasSound = Promise.withResolvers<void>();
  listener.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
    loudest = Math.max(loudest, ...data.map(Math.abs));
    if (loudest > 0) hasSound.resolve();
    const piece = pieces.add(data);
    if (piece) onPiece(toWav(piece, context.sampleRate));
  };
  context.createMediaStreamSource(stream).connect(listener);
  // A Mac can take more than a second for that. Who speaks earlier loses the first words.
  setTimeout(hasSound.resolve, LONGEST_START_MS);
  await hasSound.promise;

  return {
    microphone: (microphones.find(({ groupId }) => groupId === used?.groupId) ?? used)?.label ?? "",
    microphones: [...new Set(microphones.map(({ label }) => label))],
    level: () => {
      const level = loudest;
      loudest = 0;
      return level;
    },
    finish: () => {
      discard();
      return toWav(pieces.rest(), context.sampleRate);
    },
    discard,
  };
}

/** Microphones have different rates. A decoder brings them to the one of the model without losing sounds. */
async function toWav(samples: Float32Array<ArrayBuffer>, rate: number): Promise<Blob> {
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await decoder.decodeAudioData(encode(samples, rate));
  return new Blob([encode(audio.getChannelData(0), SAMPLE_RATE)], { type: "audio/wav" });
}

/** Writes the samples as WAV with 16 bits. */
function encode(samples: Float32Array, rate: number): ArrayBuffer {
  const bytes = 2 * samples.length;
  const file = new DataView(new ArrayBuffer(HEADER_BYTES + bytes));
  const name = (at: number, text: string) =>
    [...text].forEach((letter, index) => file.setUint8(at + index, letter.charCodeAt(0)));
  name(0, "RIFF");
  file.setUint32(4, HEADER_BYTES - 8 + bytes, true);
  name(8, "WAVEfmt ");
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true);
  file.setUint16(22, 1, true);
  file.setUint32(24, rate, true);
  file.setUint32(28, rate * 2, true);
  file.setUint16(32, 2, true);
  file.setUint16(34, 16, true);
  name(36, "data");
  file.setUint32(40, bytes, true);
  samples.forEach((sample, index) =>
    file.setInt16(HEADER_BYTES + 2 * index, Math.max(-1, Math.min(1, sample)) * 0x7fff, true),
  );
  return file.buffer;
}
