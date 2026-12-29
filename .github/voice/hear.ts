// Temporary: whether text gets worse when a recording is cut at its pauses, and how long the user waits.
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TranscribeModel } from "transcribe-cpp";
import { hasVoice } from "../../server/sound.ts";
import { fetchSpeechModel, SPEECH_MODEL } from "../../server/speechModel.ts";
import { Pieces } from "./pieces.ts";
import { volumeOf } from "./volume.ts";

const RATE = 16_000;
const FRAME = 320;
const [kind, variant] = process.argv.slice(2);
const path = join(tmpdir(), "voice-model", SPEECH_MODEL.file);
await fetchSpeechModel("https://huggingface.co", path, { signal: new AbortController().signal, onProgress: () => {} });
const model = await TranscribeModel.load(path);

const join32 = (parts: Float32Array[]) => {
  const all = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
  parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
  return all;
};
/** Makes every rest of at least 0.2 s inside of a sentence a second long, as somebody does who thinks. */
function hesitate(samples: Float32Array): Float32Array {
  const frames = Array.from({ length: Math.floor(samples.length / FRAME) }, (_, i) => samples.subarray(i * FRAME, (i + 1) * FRAME));
  const volumes = frames.map(volumeOf);
  const loud = volumes.toSorted((a, b) => a - b)[Math.floor(volumes.length * 0.9)]!;
  const parts: Float32Array[] = [];
  let quiet = 0;
  let begun = false;
  frames.forEach((frame, i) => {
    if (volumes[i]! < loud / 15) quiet += 1;
    else {
      if (begun && quiet >= 10 && quiet < 50) {
        const rest = parts.slice(-quiet);
        for (let n = quiet; n < 50; n += quiet) parts.push(...rest);
      }
      [quiet, begun] = [0, true];
    }
    parts.push(frame);
  });
  return join32(parts);
}
const clips = JSON.parse(readFileSync("clips/clips.json", "utf8")).map(({ path, text }: { path: string; text: string }) => {
  const raw = readFileSync(path);
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const loudest = samples.reduce((most, each) => Math.max(most, Math.abs(each)), 0.01);
  const even = samples.map((each) => (0.4 * each) / loudest);
  return { text, samples: kind === "hesitant" ? hesitate(even) : even };
});
const dictations = Array.from({ length: clips.length / 3 }, (_, i) => clips.slice(3 * i, 3 * i + 3)).map((three) => ({
  text: three.map(({ text }: { text: string }) => text).join(""),
  samples: join32(three.flatMap(({ samples }: { samples: Float32Array }) => {
    // Every microphone has its noise, also between sentences.
    const end = samples.slice(-RATE * 0.2);
    return [samples, end, end, end];
  })),
}));

const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\p{Z}\s]/gu, "");
const stops = (text: string) => text.match(/[\u3002.?!\uff1f\uff01]/gu)?.length ?? 0;
function distance(a: string[], b: string[]) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** How many letters are missing in rows of at least 4: words that got lost */
function lost(a: string[], b: string[]) {
  const rows = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length; i >= 0; i--)
    for (let j = b.length; j >= 0; j--)
      rows[i]![j] =
        i === a.length ? b.length - j : j === b.length ? a.length - i
        : Math.min(rows[i + 1]![j + 1]! + (a[i] === b[j] ? 0 : 1), rows[i + 1]![j]! + 1, rows[i]![j + 1]! + 1);
  let [i, j, row, sum] = [0, 0, 0, 0];
  while (i < a.length) {
    const here = rows[i]![j]!;
    if (j < b.length && here === rows[i + 1]![j + 1]! + (a[i] === b[j] ? 0 : 1)) {
      if (row >= 4) sum += row;
      [i, j, row] = [i + 1, j + 1, 0];
    } else if (here === rows[i + 1]![j]! + 1) [i, row] = [i + 1, row + 1];
    else j += 1;
  }
  return sum + (row >= 4 ? row : 0);
}

function cut(samples: Float32Array) {
  if (variant === "whole") return [{ samples, at: samples.length / RATE }];
  const pieces = new Pieces();
  const found: { samples: Float32Array; at: number }[] = [];
  for (let at = 0; at + FRAME <= samples.length; at += FRAME) {
    const piece = pieces.add(samples.slice(at, at + FRAME));
    if (piece) found.push({ samples: piece, at: (at + FRAME) / RATE });
  }
  return [...found, { samples: pieces.rest(), at: samples.length / RATE }].filter(({ samples }) => hasVoice(samples));
}
const given = { language: "ja", transcriptStyle: "clean" } as const;
await model.transcribe(clips[0].samples, given);
const sum = { off: 0, all: 0, stops: 0, wanted: 0, sound: 0, spent: 0, pieces: 0, lost: 0, wait: 0, longest: 0 };
for (const { text, samples } of dictations) {
  const cuts = cut(samples);
  let [heard, free] = ["", 0];
  for (const each of cuts) {
    const started = performance.now();
    const answer = await model.transcribe(each.samples, given);
    const spent = (performance.now() - started) / 1000;
    heard += answer.text.trim() + "|";
    free = Math.max(free, each.at) + spent;
    sum.spent += spent;
  }
  const wait = Math.max(0, free - samples.length / RATE);
  sum.wait += wait;
  sum.longest = Math.max(sum.longest, wait);
  sum.pieces += cuts.length;
  sum.sound += samples.length / RATE;
  const [a, b] = [[...plain(text)], [...plain(heard)]];
  sum.off += distance(a, b);
  sum.all += a.length;
  sum.lost += lost(a, b);
  sum.stops += stops(heard);
  sum.wanted += stops(text);
  if (variant === "whole") {
    const volumes = Array.from({ length: Math.floor(samples.length / FRAME) }, (_, i) => volumeOf(samples.subarray(i * FRAME, (i + 1) * FRAME)));
    console.log(`VOLUMES ${volumes.map((volume) => String.fromCharCode(48 + Math.min(70, Math.round(-20 * Math.log10(volume + 1e-9))))).join("")}`);
  }
  console.log(`${cuts.map(({ samples }) => (samples.length / RATE).toFixed(1)).join(" ")}\n  ${heard}\n  ${text}`);
}
const count = dictations.length;
console.log(`RESULT ${kind} ${variant}: ${((100 * sum.off) / sum.all).toFixed(1)}% wrong of ${sum.all}, ${sum.lost} lost, ${sum.stops} ends of sentences instead of ${sum.wanted}, ${(sum.pieces / count).toFixed(1)} pieces in ${(sum.sound / count).toFixed(0)} s, ${(sum.spent / sum.sound).toFixed(2)} s for a second, wait ${(sum.wait / count).toFixed(1)} s, at most ${sum.longest.toFixed(1)} s`);
process.exit(0);
