import type { ModelOption } from "../shared/chat.ts";
import { providerOf } from "../shared/models.ts";
import { normalize } from "../shared/words.ts";

/**
 * Finds the model that the user has named, by its id or by some words of its name. If several fit,
 * one of the same supplier as `near` counts. Throws which there are if that doesn't settle it.
 */
export function findModel(options: ModelOption[], named: string, near: string): ModelOption {
  // The ids of Copilot name no supplier, so they can stand for a model of another one.
  const byId = named.includes("/") && options.find(({ id }) => id === named);
  if (byId) return byId;
  const wanted = partsOf(named);
  const fitting = options.filter(({ id, name }) => {
    const parts = partsOf(`${id} ${name}`);
    return wanted.every((part) => parts.includes(part));
  });
  const own = prefer(fitting, ({ provider }) => provider === providerOf(near));
  const isWhole = (name: string) => partsOf(name).join() === wanted.join();
  const whole = prefer(own, ({ id, name }) => [name, id.slice(id.indexOf("/") + 1)].some(isWhole));
  const found = prefer(whole, ({ id }) => id === named);
  if (found.length === 1) return found[0]!;
  const list = (found.length > 0 ? found : options).map(({ id }) => id).join(", ");
  throw new Error(
    found.length > 0
      ? `"${named}" can be one of these models: ${list}. Take the newest unless the user has said which`
      : `There is no model "${named}". There are: ${list}`,
  );
}

/** Those for which something holds, or else all of them */
function prefer(options: ModelOption[], holds: (option: ModelOption) => boolean): ModelOption[] {
  const some = options.filter(holds);
  return some.length > 0 ? some : options;
}

/** The words and numbers of a name. "gpt-6.1" has the parts "gpt" and "6.1" */
function partsOf(name: string): string[] {
  return normalize(name).match(/[\p{L}\p{N}.]+/gu) ?? [];
}
