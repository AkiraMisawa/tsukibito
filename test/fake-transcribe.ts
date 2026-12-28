// Stands in for the library transcribe-cpp in the process that turns speech into text. Its model is a
// JSON file that says what is heard, because a real one has more than 1 GB.
import { appendFileSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

export type FakeSpeech = {
  hears: string;
  /** What it says again and again when it is given any hints */
  repeats?: string;
  /** Why it can't turn anything into text */
  fails?: string;
  crashes?: boolean;
};

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "transcribe-cpp") return next(specifier, context);
    return { url: import.meta.url, shortCircuit: true };
  },
});

export class OutputRepetition extends Error {}

export const TranscribeModel = {
  async load(path: string) {
    const { hears, repeats, fails, crashes }: FakeSpeech = JSON.parse(readFileSync(path, "utf8"));
    return {
      async transcribe(samples: Float32Array, given: { vocabulary?: string[]; language?: string } = {}) {
        if (!(samples instanceof Float32Array)) throw new Error("This is no sound");
        appendFileSync(`${path}.given`, `${JSON.stringify(given)}\n`);
        if (crashes) process.exit(3);
        if (fails) throw new Error(fails);
        if (repeats && given.vocabulary) throw new OutputRepetition(repeats);
        return { text: hears };
      },
    };
  },
};
