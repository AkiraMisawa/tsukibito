import { expect, test } from "vitest";
import type { Spoken } from "../shared/speech.ts";
import { exchange, place, type Placed } from "../web/placed.ts";
import { JAPANESE_SPEECH } from "./multilingual.ts";

const spoken = (text: string, heard = text): Spoken => ({
  text,
  heard,
  fixed: heard === text ? [] : [{ from: heard, to: text }],
  terms: [],
});

/** Says one after the other at the end of the text. */
function say(text: string, ...all: Spoken[]) {
  const pieces: Placed[] = [];
  for (const each of all) {
    const placed = place(text, each, text.length, text.length);
    text = placed.text;
    pieces.push(placed.piece);
  }
  return { text, pieces };
}

test("a space separates words, but not Japanese sentences", { tags: ["VOICE-1"] }, () => {
  expect(say("Note:", spoken("It is red."), spoken("Why?")).text).toBe("Note: It is red. Why?");
  expect(say("Note: ", spoken("It is red.")).text).toBe("Note: It is red.");
  const { right } = JAPANESE_SPEECH;
  expect(say("", spoken(right), spoken(right), spoken("PLA")).text).toBe(`${right}${right}PLA`);
  expect(place("Why ?", spoken("now"), 4, 4).text).toBe("Why now?");
});

test("pieces that the user hasn't changed can be exchanged", { tags: ["VOICE-9", "VOICE-16"] }, () => {
  const { text, pieces } = say("Vega. ", spoken("Vega", "via"), spoken("is red."), spoken("Vega", "via"));
  expect(text).toBe("Vega. Vega is red. Vega");
  const heard = ({ heard }: Placed) => heard;
  expect(exchange(text, pieces, heard)).toBe("Vega. via is red. via");
  // The user has written something before them, or changed one.
  expect(exchange(`Now: ${text}`, pieces.slice(1), heard)).toBe("Now: Vega. Vega is red. via");
  expect(exchange("Vega. Vega is green. Vega", pieces, () => "")).toBe("Vega.  is green.");
});
