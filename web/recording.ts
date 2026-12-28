import { SAMPLE_RATE } from "../shared/speech.ts";

const HEADER_BYTES = 44;

/** What makes calls pleasant takes away parts of words that a model needs. A quiet voice is made louder. */
const UNFILTERED = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };

export type Recording = {
  /** The name of the microphone */
  microphone: string;
  /** The names of all that can be chosen */
  microphones: string[];
  /** How loud it is right now, from 0 to 1 */
  level: () => number;
  /** Ends the recording and returns it as WAV. */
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

/** Begins to record with the microphone of the given name, if it is there. */
export async function record(wanted: string | null): Promise<Recording> {
  const stream = await listen(wanted);
  const known = await listMicrophones();
  const used = known.find(({ deviceId }) => deviceId === deviceOf(stream));
  const microphones = known.filter((each) => !isAlias(each));
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const wave = new Float32Array(analyser.fftSize);
  recorder.start();

  function release() {
    stop(stream);
    if (context.state !== "closed") void context.close();
  }
  return {
    microphone: (microphones.find(({ groupId }) => groupId === used?.groupId) ?? used)?.label ?? "",
    microphones: [...new Set(microphones.map(({ label }) => label))],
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
