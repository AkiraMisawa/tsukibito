import { SAMPLE_RATE } from "../shared/speech.ts";
import { hearFiles } from "./files.ts";
import { canHearFrames, hearFrames } from "./frames.ts";
import { atMost } from "./hearing.ts";
import { toWav } from "./wav.ts";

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
  /** Ends the recording and returns its last piece. Another one may come before that. */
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
  const hear = canHearFrames() ? hearFrames : hearFiles;
  const hearing = hear(stream, (file) => onPiece(forModel(file)));
  function discard() {
    hearing.stop();
    stop(stream);
  }
  // Who speaks before that loses the first words.
  await atMost(LONGEST_START_MS, hearing.level.hasSound);

  return {
    microphone: (microphones.find(({ groupId }) => groupId === used?.groupId) ?? used)?.label ?? "",
    microphones: [...new Set(microphones.map(({ label }) => label))],
    level: hearing.level.take,
    finish: async () => {
      const file = await hearing.rest();
      discard();
      return forModel(file);
    },
    discard,
  };
}

/** Microphones and browsers differ. A decoder makes one channel with the rate of the model of it, without losing sounds. */
async function forModel(file: ArrayBuffer | Promise<ArrayBuffer>): Promise<Blob> {
  const sound = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await file);
  const channels = Array.from({ length: sound.numberOfChannels }, (_, channel) => sound.getChannelData(channel));
  const mixed = channels[0]!.map((_, at) => channels.reduce((sum, channel) => sum + channel[at]!, 0) / channels.length);
  return new Blob([toWav(mixed, SAMPLE_RATE)], { type: "audio/wav" });
}
