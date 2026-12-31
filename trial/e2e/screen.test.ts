import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { addExpert } from "../../test/folders.ts";
import { createChat, FIRST, post, restartWith } from "../../test/harness.ts";
import { card, cells, open, page, person, posts, reply, send, tab, talkTo, watchHeading } from "./browser.ts";

test(
  "a question from an expert is answered where the work was asked for",
  { tags: ["REQ-1", "REQ-3"] },
  async () => {
    const folder = addExpert("stock", "Stock");
    const pears = join(folder, "knowledge", "pears.md");
    await restartWith({
      words: ["Three ", "boxes"],
      calls: [
        {
          by: "ask_expert",
          name: "ask_expert",
          args: { expert: "stock", title: "Count", message: "Count" },
        },
        {
          by: "Instructions for stock",
          name: "create",
          args: { path: pears, file_text: "Counted in bags" },
        },
        {
          by: "Instructions for stock",
          name: "finish_request",
          args: { conclusion: "It is three" },
        },
      ],
    });
    await open();
    await send("Count, please");
    await card().getByText("Counted in bags", { exact: false }).waitFor();
    await card().getByRole("button", { name: "Allow once", exact: false }).click();
    await posts().waitFor();
    expect(existsSync(pears)).toBe(true);

    await person("Stock").click();
    await tab("Requests").click();
    // A time, or a date if the day has ended since
    const date = expect.stringMatching(/\d[:/]\d\d/);
    await expect.poll(cells).toEqual(["Done", "Count", "It is three", "tsukibito", date]);
    await page.getByRole("main").getByRole("link", { name: "Count", exact: false }).click();
    await reply().getByText("Three boxes", { exact: false }).waitFor();
  },
);

test(
  "what needs the user comes first everywhere, until it is answered",
  { tags: ["REQ-5", "EXPERT-8", "CHAT-7", "CHAT-8"] },
  async () => {
    const by = "Instructions for stock";
    const path = join(addExpert("stock", "Stock"), "knowledge", "pears.md");
    await restartWith({
      words: ["Three boxes"],
      calls: [
        { by, name: "create", args: { path, file_text: "Counted in bags" } },
        { by, name: "finish_request", args: { conclusion: "It is three" } },
        { by: "Read it", name: "web_fetch", args: { url: "https://a.invalid/" } },
      ],
    });
    await open();
    await page.getByRole("main").getByText("Nothing needs your decision now.", { exact: false }).waitFor();
    await talkTo("Stock");
    const seen = await watchHeading();
    await send("Count");
    await card().waitFor();
    expect(await seen()).toEqual(["Stock"]);
    await talkTo("tsukibito");
    await send("Hello");
    await reply().getByText("Three boxes", { exact: false }).waitFor();

    await tab("All requests").click();
    const titles = () => page.getByRole("main").getByRole("gridcell").getByRole("link");
    await expect.poll(() => titles().allTextContents()).toEqual(["Count", "Hello"]);
    await page.getByRole("searchbox").fill("hello");
    await expect.poll(() => titles().allTextContents()).toEqual(["Hello"]);

    await talkTo("tsukibito");
    const asked = (by: string) =>
      page
        .getByRole("listitem")
        .filter({ hasText: `${by} asks:` })
        .getByRole("link")
        .last();
    expect(await asked("Stock").textContent()).toBe("Count");
    await person("Stock").click();
    await card().getByRole("button", { name: "Allow once", exact: false }).click();
    await reply().getByText("Three boxes", { exact: false }).waitFor();

    // With nothing open, the expert is ready for a new request.
    await talkTo("Stock");
    await page.getByRole("heading", { name: "Recent requests", exact: false }).waitFor();
    expect(await reply().count()).toBe(0);
    await talkTo("tsukibito");
    await page.getByRole("main").getByText("Nothing needs your decision now.", { exact: false }).waitFor();

    // tsukibito has questions too, such as about a project.
    const project = (await (await post("/api/projects", { name: "Move" })).json()).id;
    const id = await createChat({ project });
    await post(`/api/chats/${id}/messages`, { text: "Read it", model: FIRST });
    await page.getByRole("main").getByText("1 thing needs your decision.", { exact: false }).waitFor();
    await asked("tsukibito").click();
    await card().waitFor();
  },
);
