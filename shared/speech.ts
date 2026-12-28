import type { Problem } from "./problems.ts";

/** Where speech becomes text. Without a choice, the microphone asks */
export const speechPlaces = ["here", "azure", "off"] as const;
export type SpeechPlace = (typeof speechPlaces)[number];

/** The model that turns speech into text on this computer */
export type SpeechModel = {
  state: "none" | "loading" | "ready";
  /** In bytes */
  loaded: number;
  size: number;
  /** Why it could not be fetched */
  problem: Problem | null;
};

export type SpeechView = {
  place: SpeechPlace | null;
  /** The address or the folder that the model comes from */
  source: string;
  /** The name of the one that the user has chosen */
  microphone: string | null;
  model: SpeechModel;
};

/** A word that the glossary has put right */
export type Fix = { from: string; to: string };

/** What a recording says */
export type Spoken = {
  text: string;
  /** The same before the glossary has put anything right */
  heard: string;
  fixed: Fix[];
  /** Which other words are written as in the glossary */
  terms: string[];
};

/** What every recording is sent as: WAV with 16 bits */
export const SAMPLE_RATE = 16_000;
