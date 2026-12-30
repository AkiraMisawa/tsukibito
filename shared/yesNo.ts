import type { Decision, Question } from "./chat.ts";
import { locales } from "./locales/index.ts";
import { normalize } from "./words.ts";

// Reads a short answer to a question for permission, in any language of the app. A model reads others.

/** Longer ones say more than yes or no. */
const LONGEST = 40;
/** Longer ones, and questions, aren't worth asking a model whether they are an answer. */
export const LONGEST_ANSWER = 200;

/** Without what may stand between and behind the words. A question mark stays, because it makes a doubt of them. */
const compact = (text: string) => normalize(text).replaceAll("’", "'").replace(/[\s\u3001\u3002,.!]/g, "").replace(/[\u30fc~]+$/, "");

/** Texts that consist only of these words, however many. The words are separated by commas */
function only(lists: string[]): RegExp {
  const words = lists.flatMap((list) => list.split(",")).map(compact);
  return new RegExp(`^(?:${words.join("|")})+$`);
}

const all = Object.values(locales).map(({ approval }) => approval.answers);
const YES = only(all.map(({ yes }) => yes));
const NO = only(all.map(({ no }) => no));

/** null if it says anything else, or both */
export function readYesNo(text: string): boolean | null {
  if (text.length > LONGEST) return null;
  const said = compact(text);
  if (YES.test(said)) return true;
  return NO.test(said) ? false : null;
}

/** Whether a text can be an answer that is worth a look of a model */
export const mayAnswer = (text: string) => text.length <= LONGEST_ANSWER && !/[?？]\s*$/.test(text);

/** What a plain yes stands for. Commands need folders and sites again and again. */
export const plainYes = ({ kind }: Question): Decision => (kind === "folder" || kind === "network" ? "session" : "once");

/** What the user has decided in words. null if they haven't. `more` is whether they also said something else */
export type Consent = { decision: Decision | null; more: boolean };

/** Whoever has asked hears what is said beside a no. The rest goes on as a message. */
export const isPassedOn = ({ decision, more }: Consent) => decision === "deny" && more;
