import { z } from "zod";
import type { Trial } from "../shared/chat.ts";
import type { Agent } from "./agent.ts";

export const pictureSchema = z.int().min(1).describe("The number of the page when you saw that");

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

/** So many pictures are kept for the list of what an expert has tried. */
const MOST_PICTURES = 40;

/** What a page looked like, and when */
export type Picture = { png: Buffer; at: number };

/** The latest pictures of a web app, counted from 1 */
export class LatestPictures {
  readonly #pictures = new Map<number, Picture>();
  #count = 0;

  /** Returns its number. */
  add(png: Buffer): number {
    this.#count++;
    this.#pictures.set(this.#count, { png, at: Date.now() });
    this.#pictures.delete(this.#count - MOST_PICTURES);
    return this.#count;
  }

  get(number: number): Picture | undefined {
    return this.#pictures.get(number);
  }
}

/** The pictures with these numbers. Fails if one is gone */
export function findPictures(agent: Agent, chatId: string, numbers: number[]): Map<number, Picture> {
  return new Map(
    numbers.map((number) => {
      const picture = agent.browsers?.pictureOf(chatId, number);
      if (!picture) throw new Error(`There is no picture ${number} any more. Look at the page again for a new one, or leave it out`);
      return [number, picture];
    }),
  );
}

/** Keeps a picture with the conversation, and returns the address to read it with. */
export function keepPicture(agent: Agent, chatId: string, { png }: Picture): string {
  return `${chatId}/${agent.pictures.save(chatId, { png: png.toString("base64") })}`;
}

/** Keeps the pictures that they name, or none of them if one is gone. */
export function keepTrials(agent: Agent, chatId: string, trials: z.output<typeof trialSchema>[]): Trial[] {
  const named = trials.flatMap(({ picture, problem }) => [picture, problem?.picture ?? picture]);
  const pictures = [...findPictures(agent, chatId, named)];
  const kept = new Map(pictures.map(([number, picture]) => [number, keepPicture(agent, chatId, picture)]));
  return trials.map(({ picture, problem, ...trial }) => ({
    ...trial,
    picture: kept.get(picture)!,
    problem: problem && { ...problem, picture: kept.get(problem.picture ?? 0) },
  }));
}
