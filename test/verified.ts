import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Call } from "./fake-azure.ts";
import { copies, type FakeForge } from "./fake-forge.ts";
import { addExpert, write } from "./folders.ts";
import { azure, createChat, restartWith, SHELL_TOOL } from "./harness.ts";
import { say } from "./published.ts";

// An expert who has named two conditions for its change of a price, and verifies them.

export const CUT = "The second price is a number";
export const REST = "The other prices stay the same";
const NAME: Call = {
  name: "name_conditions",
  args: {
    conditions: [CUT, REST].map((what) => ({ what, how: "a search", from: "user" })),
  },
};
export const verify = (what: string, more: object): Call => ({
  name: "verify_condition",
  args: { condition: what, holds: true, said: "Found it", ...more },
});

/** A file in the copy */
export const copy = (path: string) => join(copies()[0]!, path);
export const setPrice = (price: string) => writeFileSync(copy("price.txt"), `one\n${price}\nthree\n`);
/** Ends well if the text is there, and writes the line */
export const search = (text: string) => `git grep -n ${text} -- price.txt`;
export const run = (command: string): Call => ({
  name: SHELL_TOOL,
  args: { command: `cd "${copy(".")}" && ${command}`, description: "Search" },
});

/** Has an expert open its copy and name the conditions. */
export async function begin(forge: FakeForge): Promise<string> {
  addExpert("dev", "Developer");
  write("projects/move/PROJECT.md", `---\nname: Move the prices\nrepositories: [${forge.address}]\n---\n`);
  await restartWith({ words: ["ok"], calls: [{ name: "open_repository", args: { repository: "pricer" } }, NAME] });
  const id = await createChat({ project: "move", expert: "dev" });
  await say(id);
  return id;
}

/** Has the expert make these calls. Returns the answers to those that aren't commands. */
export async function work(id: string, ...calls: Call[]): Promise<string[]> {
  await restartWith({ words: ["ok"], calls });
  await say(id);
  const input = azure.requests.at(-1)!.body.input as { type?: string; output?: unknown }[];
  const outputs = input.filter(({ type }) => type === "function_call_output").map(({ output }) => String(output));
  return outputs.slice(-calls.length).filter((_, index) => calls[index]!.name !== SHELL_TOOL);
}
