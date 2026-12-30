import { join } from "node:path";
import { open, page } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { copies, startFakeForge } from "./fake-forge.ts";
import { createChat, restartWith } from "./harness.ts";
import { addDeveloper, say } from "./published.ts";

// The copy of a repository that an expert changes, and the pane that shows what is different in it.

export const OPEN: Call = { name: "open_repository", args: { repository: "pricer" } };
export const lines = (count: number, change: Record<number, string> = {}) =>
  Array.from({ length: count }, (_, index) => `${change[index + 1] ?? `line ${index + 1}`}\n`).join("");

/** A file in the copy of the first request */
export const copy = (...path: string[]) => join(copies()[0]!, ...path);
export const pane = () => page.getByRole("complementary", { name: "Changes" });
/** A file with its differences */
export const part = (name: string) => pane().locator("details").filter({ hasText: name });
export const opener = () => page.locator("footer").getByRole("button", { name: /changed file/ });

/** Opens the conversation of an expert that has a copy of these files. */
export async function openCopy(files: Record<string, string>): Promise<string> {
  addDeveloper(await startFakeForge({ files }));
  await restartWith({ words: ["ok"], calls: [OPEN] });
  const id = await createChat({ expert: "dev" });
  await say(id);
  return id;
}

export async function show(id: string): Promise<void> {
  await open();
  await page.evaluate((id) => (location.hash = `#${id}`), id);
}

/** Has the expert write other text in place of a line. */
export const edit = (name: string, line: string, text = `changed ${line}`): Call => ({
  name: "edit",
  args: { path: copy(name), old_str: `${line}\n`, new_str: `${text}\n` },
});
