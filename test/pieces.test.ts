import { expect, test } from "vitest";
import { FRAME_SECONDS } from "../shared/volume.ts";
import { Pieces } from "../web/pieces.ts";
import { voice } from "./speech.ts";

const RATE = 48_000;

/** Records what is heard at each time for so many seconds, and returns when each piece ends. */
function cut(sound: (time: number) => number, seconds: number) {
  const pieces = new Pieces();
  const size = RATE * FRAME_SECONDS;
  const found: Float32Array[] = [];
  for (let at = 0; at < seconds * RATE; at += size) {
    const piece = pieces.add(Float32Array.from({ length: size }, (_, index) => sound((at + index) / RATE)));
    if (piece) found.push(piece);
  }
  let end = 0;
  return [...found, pieces.rest()].map(({ length }) => (end += length / RATE));
}

/** Somebody who speaks except at these times, which are given as beginnings and ends */
const pausing = (...pauses: [number, number][]) => (time: number) =>
  pauses.some(([from, to]) => time >= from && time < to) ? 0 : voice(time);

const between = (from: number, to: number) => ({
  asymmetricMatch: (time: number) => time > from && time < to,
  toString: () => `between ${from} and ${to}`,
});

test("a recording is cut in a pause", { tags: ["VOICE-16"] }, () => {
  // The first pause comes after too few words, the second is only one between words.
  const pauses = pausing([4, 5], [9, 9.4], [11, 12], [21, 22]);
  expect(cut(pauses, 25)).toEqual([between(11, 12), between(21, 22), 25]);
  // Nobody pauses.
  expect(cut(voice, 20)).toEqual([20]);
});

test("a steady noise is a pause, too", { tags: ["VOICE-16"] }, () => {
  const hum = (time: number) => 0.02 * Math.sin(2 * Math.PI * 100 * time);
  expect(cut((time) => hum(time) + pausing([9, 10])(time), 12)).toEqual([between(9, 10), 12]);
});

test("words that are said softly are neither cut nor left out", { tags: ["VOICE-16"] }, () => {
  // Without a rest between two words, nothing tells how loud the noise is.
  const fast = (time: number) => (0.3 + 0.2 * Math.sin(2 * Math.PI * 3 * time)) * Math.sin(2 * Math.PI * 150 * time);
  expect(cut((time) => (time % 7 < 5 ? 1 : 0.25) * fast(time), 30)).toEqual([30]);
});

test("silence before the first word is left out", { tags: ["VOICE-16"] }, () => {
  expect(cut(() => 0, 60)).toEqual([1]);
  expect(cut(pausing([0, 40]), 43)).toEqual([between(3.9, 4.1)]);
});
