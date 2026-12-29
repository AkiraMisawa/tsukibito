// Turns speech into text with the model at the given path. It is a process of its own, so that the
// memory of the model is free again afterwards and a crash in it leaves the app alone.
import { TranscribeModel } from "transcribe-cpp";

export type SpeechOrder = { id: number; samples: Float32Array; language?: string };
export type SpeechAnswer = { id: number; text?: string; problem?: string };

const model = TranscribeModel.load(process.argv[2]!);
// Whoever asks for a text gets the reason.
model.catch(() => {});

process.on("message", async ({ id, samples, language }: SpeechOrder) => {
  const answer = (rest: Omit<SpeechAnswer, "id">) => process.send!({ id, ...rest });
  try {
    // "Clean" asks to leave out what people say while they think.
    const { text } = await (await model).transcribe(samples, { language, transcriptStyle: "clean" });
    answer({ text: text.trim() });
  } catch (error) {
    answer({ problem: (error as Error).message });
  }
});
process.on("disconnect", () => process.exit());
