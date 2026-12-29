import { z } from "zod";
import type { Trial } from "../shared/chat.ts";
import type { Agent } from "./agent.ts";

const pictureSchema = z.int().min(1).describe("The number of the page when you saw that");

/** What an expert says that it has tried in its web app */
export const trialSchema = z.strictObject({
  what: z.string().trim().min(1).describe("In the language of the user, such as: An empty field shows the total of all"),
  works: z.boolean().describe("Now, after your corrections"),
  picture: pictureSchema,
  problem: z
    .strictObject({ text: z.string().trim().min(1), picture: pictureSchema.optional() })
    .optional()
    .describe("What was wrong before you corrected it, or still is"),
});

/** Keeps the pictures that they name with the conversation, or none of them if one is gone. */
export function keepTrials(agent: Agent, chatId: string, trials: z.output<typeof trialSchema>[]): Trial[] {
  const named = trials.flatMap(({ picture, problem }) => [picture, problem?.picture ?? picture]);
  const pictures = [...new Set(named)].map((number) => {
    const picture = agent.browsers!.pictureOf(chatId, number);
    if (!picture) {
      throw new Error(`There is no picture ${number} any more. Look at the page again for a new one, or leave out that of the problem`);
    }
    return { number, png: picture.toString("base64") };
  });
  const kept = new Map(pictures.map(({ number, png }) => [number, `${chatId}/${agent.pictures.save(chatId, { png })}`]));
  return trials.map(({ picture, problem, ...trial }) => ({
    ...trial,
    picture: kept.get(picture)!,
    problem: problem && { ...problem, picture: kept.get(problem.picture ?? 0) },
  }));
}
