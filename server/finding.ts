import { isMeant, shortId } from "../shared/requestId.ts";
import { normalize, wordsOf } from "../shared/words.ts";

const MAX_NAMED = 10;

export type Named = { id: string; name: string };

/**
 * Finds what the model means, by the id, by the whole name, or by words of it. Throws which ones
 * there are if it isn't clear. `isSo` tells of which a change would do nothing.
 */
export function find<T extends Named>(all: T[], given: string, what: string, isSo: (id: string) => boolean = () => false): T {
  if (!given) throw new Error(`Nothing was changed. Say in \`to\` which ${what} is meant`);
  const byId = all.find(({ id }) => isMeant(id, given));
  if (byId) return byId;
  const words = wordsOf(given);
  const fitting = all.filter(({ name }) => words.every((word) => normalize(name).includes(word)));
  const whole = fitting.filter(({ name }) => normalize(name) === normalize(given));
  const near = whole.length > 0 ? whole : fitting;
  const open = near.filter(({ id }) => !isSo(id));
  const found = open.length > 0 ? open : near;
  if (found.length === 1) return found[0]!;
  const listed = (found.length > 0 ? found : all).slice(0, MAX_NAMED).map(({ id, name }) => `${shortened(id)} ${oneLine(name)}`);
  const reason = found.length > 0 ? `"${given}" can be any of these. Ask the user` : `No ${what} has the words "${given}". The latest are`;
  throw new Error(`Nothing was changed. ${reason}:\n${listed.join("\n") || "none"}`);
}

/** Ids that the app has made are long and say nothing. */
const shortened = (id: string) => (/^[\w-]*[0-9a-f]{12}$/.test(id) ? shortId(id) : id);

/** A title can come from any message. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ");
