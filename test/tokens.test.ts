import { expect, test } from "vitest";
import { addExpert, write } from "./folders.ts";
import { azure, createChat, desktop, FIRST, home, post, restartWith, watchUntil, WITH_CLAUDE } from "./harness.ts";

type Body = { instructions: string; tools: object[]; input: { role?: string }[] };

async function talk(id: string, text: string): Promise<void> {
  await post(`/api/chats/${id}/messages`, { text, model: FIRST });
  await watchUntil(id, (s) => !s.running);
}

const lastBody = () => JSON.stringify(azure.requests.at(-1)!.body);

// About 1,850, 2,360 and 3,900 tokens when this was written, plus a tenth for small edits. With
// Claude, the last one is 7,500, and more where paths are long, because Claude Code explains its
// sandbox. A project adds up to 1,000 tokens, half of them for its list. The tool that asks with choices
// added 1,000 characters later, and the one for steps 700. What each has to know about feedback on pull requests
// added 250 for tsukibito and 900 for an expert with repositories, how a report shows files 180 in a project, and
// what has tested a change 300, and asking for what the sandbox keeps back 750. Asking the others in a project
// added 1,100 for an expert, and looking for the cause of a failure 200 for each.
// Trying web apps added 1,100 for an expert with repositories, most of it the search for its two tools.
// Using web pages in the browser added the same search, 600, for an expert that has no other rare tool.
// Naming the files that go along with a request added 120 for whoever can ask an expert.
// Reading and changing tasks added 1,300 for tsukibito.
// Reading PDFs among the files of a project added 200 for tsukibito.
// Naming a model for a request, and going on with one about the same topic, added 400 for whoever can ask an expert.
// Beginning another request from one added 120 for whoever is in charge.
// Changing the app for the user added 1,250 for tsukibito.
// Writing a diagram that the app draws added 330 in a project.
// Looking up what came of a week added 150 for tsukibito.
// Naming what has to hold before work counts as done added 1,000 for an expert with repositories, and verifying it 900.
// Asking the user about what can't be verified added 950 for whoever of these is in charge.
// Saying the conditions in the language of a pull request added 100.
// Linking the pages of the app where something is up to the user added 390 for everybody.
// Having work done in a project that it belongs to added 300 for tsukibito outside of projects.
// Offering a change of the app that their work needs added 110 for experts.
// Saying how many choices to recommend, and to link such a page without looking further, added 60 for everybody.
// Answering each note of the user on lines added 500 for an expert with repositories.
// Writing slides that the app places added 200 in a project, and showing diagrams in reports 30.
// Showing what the user wants to see added 880 for tsukibito.
// Knowing what is open beside the conversation added 130 for tsukibito.
// Keeping results outside of projects added 220 for whoever works there.
// Raise a limit only if what was added is worth sending with every message.
test.for([
  ["tsukibito", {}, 15_480],
  // Claude has longer descriptions of the tools for files, but tsukibito doesn't have those.
  ["an expert", { expert: "stock" }, WITH_CLAUDE ? 17_920 : 16_120],
  ["tsukibito in a project", { project: "move" }, 19_340],
  ["an expert in a project", { project: "move", expert: "stock" }, WITH_CLAUDE ? 22_980 : 21_280],
  ["an expert with repositories", { expert: "dev" }, WITH_CLAUDE ? 44_270 : 31_170],
] as const)(
  "what %s is sent every time stays small",
  { tags: ["TOKEN-6"] },
  async ([, options, limit]) => {
    addExpert("stock", "Stock");
    addExpert("sales", "Sales");
    addExpert("dev", "Developer", "repositories: [https://github.com/acme/pricer.git]\n");
    write("projects/move/PROJECT.md", "---\nname: Move the stock\ngoal: Empty by March\n---\n");
    // In the desktop app, experts can do more. Nobody opens a page here.
    desktop.openView = () => Promise.reject(new Error("There is no browser"));
    await restartWith({ words: ["ok"] });
    // However much a project keeps, only the newest of it is listed.
    for (let i = 10; i < 99; i++) write(`projects/move/memory/${i}.md`, `# Limit of shelf ${i}`);
    await talk(await createChat(options), "Hello");
    const { instructions, tools, input } = azure.requests[0]!.body as unknown as Body;
    // Claude Code explains its sandbox and the computer here.
    const more = input.filter(({ role }) => role === "system");
    // The folder of the tests has a longer path on a Mac, and some time zones have longer names.
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    const sent = `${instructions}${JSON.stringify([tools, more])}`;
    const same = [home, JSON.stringify(home).slice(1, -1)].reduce((text, path) => text.replaceAll(path, "~"), sent);
    expect(same.replaceAll(timeZone, "UTC").length).toBeLessThan(limit);
  },
);

test("a long conversation is replaced by a summary", { tags: ["TOKEN-7"] }, async () => {
  const id = await createChat();
  await talk(id, "word ".repeat(100_000));
  await talk(id, WITH_CLAUDE ? "word ".repeat(100_000) : "Second");
  expect(lastBody().length).toBeGreaterThan(500_000);
  if (WITH_CLAUDE) await talk(id, "Third");
  const all = () => JSON.stringify(azure.requests.map(({ body }) => body.input.at(-1)));
  // Copilot writes the summary in the background after a reply, and Claude before the next one.
  await expect.poll(all).toContain("summary of the conversation");
  await expect
    .poll(async () => {
      await talk(id, "Next");
      return lastBody().length;
    })
    .toBeLessThan(50_000);
});
