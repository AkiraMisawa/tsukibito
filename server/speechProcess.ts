// Turns speech into text with the model at the given path. It is a process of its own, so that the
// memory of the model is free again afterwards and a crash in it leaves the app alone.
import { OutputRepetition, TranscribeModel } from "transcribe-cpp";

export type SpeechOrder = { id: number; samples: Float32Array; hints: string[]; language?: string };
export type SpeechAnswer = { id: number; text?: string; problem?: string };

const model = TranscribeModel.load(process.argv[2]!);
// Whoever asks for a text gets the reason.
model.catch(() => {});

/**
 * Left to itself, the model translates some sentences that are full of English words, so it is told the
 * language. If it goes on and on with the same words, it tries without anything that may mislead it.
 */
async function hear({ samples, hints, language }: SpeechOrder): Promise<string> {
  const loaded = await model;
  const { text } = await loaded.transcribe(samples, { vocabulary: hints, language }).catch((error) => {
    if (error instanceof OutputRepetition) return loaded.transcribe(samples);
    throw error;
  });
  return text.trim();
}

process.on("message", async (order: SpeechOrder) => {
  const answer = (rest: Omit<SpeechAnswer, "id">) => process.send!({ id: order.id, ...rest });
  try {
    answer({ text: await hear(order) });
  } catch (error) {
    answer({ problem: (error as Error).message });
  }
});
process.on("disconnect", () => process.exit());
