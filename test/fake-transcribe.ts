// Stands in for the library transcribe-cpp in the process that turns speech into text. Its model is a
// JSON file that says what is heard, because a real one has more than 1 GB.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

export type FakeSpeech = {
  /** With several, each recording gets the next one, and nothing after the last one. */
  hears: string | string[];
  /** Why it can't turn anything into text */
  fails?: string;
  crashes?: boolean;
};

/** How it was told to turn a recording into text */
export type Given = { language?: string; transcriptStyle?: string };

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "transcribe-cpp") return next(specifier, context);
    return { url: import.meta.url, shortCircuit: true };
  },
});

export const TranscribeModel = {
  async load(path: string) {
    const { hears, fails, crashes }: FakeSpeech = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(`${path}.loaded`, "");
    const next = () => (Array.isArray(hears) ? (hears.shift() ?? "") : hears);
    return {
      async transcribe(samples: Float32Array, given: Given) {
        if (!(samples instanceof Float32Array)) throw new Error("This is no sound");
        appendFileSync(`${path}.given`, `${JSON.stringify(given)}\n`);
        if (crashes) process.exit(3);
        if (fails) throw new Error(fails);
        return { text: next() };
      },
    };
  },
};
