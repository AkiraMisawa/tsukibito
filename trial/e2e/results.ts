import { open, page, person, posts, send } from "./browser.ts";
import type { Call } from "../../test/fake-azure.ts";
import { addExpert } from "../../test/folders.ts";
import { post, restartWith } from "../../test/harness.ts";

const STOCK = "Instructions for stock";

export const talk = () => page.getByRole("main");
/** What stands beside the conversation */
export const pane = () => page.getByRole("complementary", { name: "Threads, tasks and files", exact: false });
export const versions = () => pane().getByRole("combobox", { name: "Versions", exact: false });
export const keep = (name: string, content: string, by = STOCK): Call => ({
  by,
  name: "save_to_project",
  args: { kind: "files", name, content, replace: true },
});

/** Opens a project whose expert saves something with the first request. */
export async function begin(...saved: Call[]): Promise<string> {
  addExpert("stock", "Stock");
  const args = { expert: "stock", title: "Count", message: "Please count" };
  const ask = { by: "ask_expert", name: "ask_expert", args };
  const finish = { by: STOCK, name: "finish_request", args: { conclusion: "It is 4" } };
  await restartWith({ words: ["Four ", "boxes"], calls: [ask, ...saved, finish] });
  const response = await post("/api/projects", { name: "Move the stock" });
  await open();
  await person("Move the stock").click();
  // Until then, the message field is that of tsukibito.
  await page.getByRole("heading", { name: "Move the stock", exact: false }).waitFor();
  await send("How many are there?");
  await posts().waitFor();
  return (await response.json()).id;
}
