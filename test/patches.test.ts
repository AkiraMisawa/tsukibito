import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import type { Approval } from "../shared/chat.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert, write } from "./folders.ts";
import { azure, changeSetting, createChat, home, post, restartWith, watchUntil } from "./harness.ts";

// Copilot gives some models `apply_patch` and `rg` in place of `create`, `edit` and `grep`.

const MODELS = ["gpt-5.5", "gpt-6-luna", "mai-code-2-flash"];
/** One that gets the usual tools. test/tokens.test.ts limits what it is sent. */
const OTHER = "gpt-5";

type SentTool = { name: string; description?: string; defer_loading?: boolean };
type Body = { instructions?: string; tools: SentTool[]; input: { role?: string }[] };

let expert: string;

beforeEach(() => {
  expert = addExpert("stock", "Stock");
});

const patch = (...lines: string[]): Call => ({
  name: "apply_patch",
  args: { patch: ["*** Begin Patch", ...lines, "*** End Patch", ""].join("\n") },
});

/** Has the expert make the calls, and allows whatever it asks for. Returns the questions. */
async function work(name: string, calls: Call[] = []): Promise<Approval[]> {
  await restartWith({ words: ["Done"], calls });
  await changeSetting("azure.models", [...MODELS, OTHER].map((id) => ({ id })));
  const model = `azure/${name}`;
  const id = await createChat({ expert: "stock", model });
  await post(`/api/chats/${id}/messages`, { text: "Note it", model });
  const asked: Approval[] = [];
  const isNew = ({ id }: Approval) => !asked.some((one) => one.id === id);
  for (;;) {
    const { running, approvals } = await watchUntil(id, (s) => !s.running || s.approvals.some(isNew));
    if (!running) return asked;
    for (const approval of approvals.filter(isNew)) {
      asked.push(approval);
      await post(`/api/chats/${id}/approvals/${approval.id}`, { decision: "once" });
    }
  }
}

const lastBody = () => azure.requests.at(-1)!.body as unknown as Body;
const known = (name: string) => join(expert, "knowledge", name);

/**
 * Characters that the model reads with every message. Of a tool that it has to search for, these are the
 * name and the description (https://developers.openai.com/api/docs/guides/tools-tool-search).
 */
function read({ instructions = "", tools, input }: Body): number {
  const seen = tools.map((tool) => (tool.defer_loading ? { name: tool.name, description: tool.description } : tool));
  return instructions.length + JSON.stringify([seen, input.filter(({ role }) => role === "system")]).length;
}

test.for(MODELS)("%s can search and write, and isn't sent more than others", { tags: ["KNOW-6", "TOKEN-6"] }, async (name) => {
  await work(OTHER);
  const usual = read(lastBody());
  await work(name);
  expect(lastBody().tools.map(({ name }) => name)).toEqual(expect.arrayContaining(["apply_patch", "rg", "view"]));
  // mai-code-2-flash gets about 1,200 more, because of a text about safety. What the SDK says to these
  // models about writing code would add at least 1,400.
  expect(read(lastBody()) - usual).toBeLessThan(1500);
});

test("an expert searches, and changes its files once the user has allowed each", { tags: ["KNOW-6", "SAFE-7"] }, async () => {
  const asked = await work("gpt-5.5", [
    { name: "rg", args: { pattern: "Body of", output_mode: "content" } },
    patch(
      `*** Add File: ${known("fruit/pear.md")}`,
      "+Count by the bag",
      `*** Update File: ${known("index.md")}`,
      "@@",
      "-- [facts](facts.md): facts about stock",
      "+- [pear](fruit/pear.md): how to count pears",
    ),
    patch(`*** Delete File: ${known("facts.md")}`),
  ]);
  expect(JSON.stringify(lastBody())).toContain("facts.md:Body of the facts about stock");
  const file = (name: string, content: string) => ({
    kind: "write",
    files: [join("knowledge", name)],
    content: expect.stringContaining(content),
  });
  expect(asked).toMatchObject([
    file(join("fruit", "pear.md"), "Count by the bag"),
    file("index.md", "+- [pear]"),
    file("facts.md", "-Body of the facts about stock"),
  ]);
  expect(readFileSync(known("fruit/pear.md"), "utf8")).toContain("Count by the bag");
  expect(readFileSync(known("index.md"), "utf8")).toMatch(/^- \[pear\].*\s*$/);
  expect(existsSync(known("facts.md"))).toBe(false);
});

test("a patch or a search doesn't reach other files", { tags: ["SAFE-6", "SAFE-7", "SAFE-14"] }, async () => {
  const secret = write("secret.txt", "hidden content\n");
  const outside = join(home, "outside.md");
  const change = ["@@", "-Body of the facts about stock", "+Changed"];
  const asked = await work("gpt-5.5", [
    { name: "rg", args: { pattern: "hidden", output_mode: "content", paths: [known(""), secret] } },
    patch(`*** Add File: ${outside}`, "+New"),
    patch(`*** Update File: ${known("facts.md")}`, `*** Move to: ${outside}`, ...change),
    patch(`*** Update File: ${secret}`, `*** Move to: ${known("moved.md")}`, "@@", "-hidden content", "+Changed"),
    patch(`*** Delete File: ${secret}`),
    patch(`*** Update File: ${join(expert, "EXPERT.md")}`, "@@", "-Instructions for stock", "+Changed"),
    patch(`*** Add File: ${known("login.md")}`, "+password=plum-Orchid-4471"),
  ]);
  expect(asked).toEqual([]);
  // The search would have shown the name of the file with it.
  expect(JSON.stringify(lastBody())).not.toContain("secret.txt:hidden content");
  expect(readFileSync(secret, "utf8")).toBe("hidden content\n");
  expect(readFileSync(known("facts.md"), "utf8")).toBe("Body of the facts about stock\n");
  expect(readFileSync(join(expert, "EXPERT.md"), "utf8")).toContain("Instructions for stock");
  for (const path of [outside, known("moved.md"), known("login.md")]) expect(existsSync(path)).toBe(false);
});
