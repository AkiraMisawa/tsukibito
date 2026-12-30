import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { message, page, person, readyToSend, reply, send } from "./browser.ts";
import { azure, host, restartWith } from "./harness.ts";
import { begin, keep, pane, talk } from "./results.ts";

const NIGHT = `# The nightly run
stage Input, outside
  market Market data | Closing prices
stage Compute
  loader Loader | Checks the prices
  worker Risk run | Takes the next job
stage Output
  results Results | Kept by version
market -> loader | reads at 9 pm
loader -> worker
worker -> results | writes
`;
const AGAIN = "# The recalculation\nstage Compute\n  run Risk run | Only what has changed\nstage Output\n  store Results\nrun -> store\n";

const drawing = (name = "The nightly run") => pane().getByRole("group", { name });
const thing = (name: string) => drawing().getByRole("button", { name, exact: true });
/** What the message is about */
const added = () => page.locator(".composer .part:not(.offer)").allTextContents().then((all) => all.map((each) => each.replace(/×$/, "")));
const pointed = () => drawing().locator("[aria-pressed=true]").evaluateAll((all) => all.map((each) => each.getAttribute("aria-label")));
const openIt = async () => {
  await talk().getByRole("link", { name: /^The nightly run/ }).click();
  await thing("Loader").waitFor();
};
const status = () => page.locator("footer").getByRole("status");
const button = (name: string | RegExp) => page.getByRole("button", { name });

/** Pulls a frame from outside of the first to outside of the last of these. */
async function pull(first: string, last: string, until = async () => {}) {
  const [from, to] = [(await thing(first).boundingBox())!, (await thing(last).boundingBox())!];
  await page.mouse.move(from.x - 4, from.y - 4);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2);
  await page.mouse.move(to.x + to.width + 4, to.y + to.height + 4);
  await until();
  await page.mouse.up();
}

test("the user points at things in a diagram", { tags: ["PROJ-60"] }, async () => {
  await begin(keep("night.diagram", NIGHT), keep("again.diagram", AGAIN));
  await openIt();
  await thing("Loader").click();
  await expect.poll(added).toEqual(["The nightly run: Loader"]);
  expect(await pointed()).toEqual(["Loader"]);
  // They go on in the text at once.
  expect(await message().evaluate((field) => field === document.activeElement)).toBe(true);
  await thing("reads at 9 pm").click();
  // An arrow without words
  await thing("Loader → Risk run").locator("[data-kind=reach]").click({ force: true });
  await expect.poll(added).toEqual(["The nightly run: Loader", "The nightly run: reads at 9 pm", "The nightly run: Loader → Risk run"]);
  await thing("Loader").click();
  await expect.poll(pointed).toEqual(["Loader → Risk run", "reads at 9 pm"]);
  await button("Take The nightly run out of the message").first().click();
  await expect.poll(pointed).toEqual(["Loader → Risk run"]);
  await button("Take The nightly run out of the message").click();

  // With the keys, they stay in the diagram.
  await thing("Stage Compute").focus();
  await page.keyboard.press("Enter");
  await expect.poll(added).toEqual(["The nightly run: Compute"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await expect.poll(added).toEqual([]);

  // Escape gives a frame up, and nothing else.
  await pull("Loader", "Risk run", async () => {
    await expect.poll(() => drawing().locator("[data-kind=frame]").count()).toBe(1);
    expect(await drawing().locator("[role=button][data-pointed]").count()).toBe(2);
    await page.keyboard.press("Escape");
    await expect.poll(() => drawing().locator("[data-kind=frame]").count()).toBe(0);
  });
  expect(await added()).toEqual([]);
  await pull("Loader", "Risk run");
  await expect.poll(added).toEqual(["The nightly run: Loader", "The nightly run: Risk run"]);
  // Another one adds to it.
  await pull("Results", "Results");
  await expect.poll(pointed).toEqual(["Loader", "Risk run", "Results"]);

  // The other diagram has some of them, too.
  await button("Risk run, Results in another diagram").click();
  await expect.poll(added).toEqual([
    ...["Loader", "Risk run", "Results"].map((name) => `The nightly run: ${name}`),
    ...["Risk run", "Results"].map((name) => `The recalculation: ${name}`),
  ]);
  await expect.poll(() => button(/in another diagram/).count()).toBe(0);
});

test("words about a diagram change it at once, and one click undoes that", { tags: ["PROJ-61"] }, async () => {
  const project = await begin(keep("night.diagram", NIGHT), keep("again.diagram", AGAIN));
  const answer = {
    look: { A: { direction: "down" } },
    lines: { A6: "worker Risk | Takes the next job", B3: "run Risk | Only what has changed" },
    said: "Both are called Risk now",
  };
  let isReady = () => {};
  const ready = new Promise<void>((resolve) => (isReady = resolve));
  await restartWith({ words: ["Fine"], judge: () => JSON.stringify(answer), judgeUntil: ready });
  await openIt();
  await thing("Risk run").click();
  await button("Risk run in another diagram").click();
  await page.getByText("The app corrects the diagram itself. What needs more than that goes to").waitFor();
  await send("Call it Risk");
  await expect.poll(() => status().allTextContents()).toEqual(["Correcting the diagram…"]);
  isReady();
  await thing("Risk").waitFor();
  await expect.poll(added).toEqual([]);
  expect(await message().inputValue()).toBe("");
  expect(await status().textContent()).toMatch(/^Both are called Risk now \d+ tokens/);
  // It isn't part of the conversation, and no expert was asked.
  expect(await talk().getByText("Call it Risk").count()).toBe(0);
  expect(azure.requests).toEqual([]);
  const { projects } = await host.agent;
  const names = () => ["night", "again"].map((name) => projects.read(project, `files/${name}.diagram`)!.includes("Risk run"));
  expect(names()).toEqual([false, false]);
  await status().getByRole("button", { name: "Undo" }).click();
  await thing("Risk run").waitFor();
  expect(names()).toEqual([true, true]);
  await status().getByText("Undone.").waitFor();

  // The same words, for somebody who knows more
  await status().getByRole("button", { name: "Have Stock do it" }).click();
  await talk().getByText("Call it Risk").waitFor();
  await expect.poll(() => azure.requests.length).toBeGreaterThan(0);
  expect(JSON.stringify(azure.requests[0]!.body)).toContain("worker Risk run | Takes the next job");
  await expect.poll(() => status().count()).toBe(0);
});

test("what the small model can't do goes to the expert", { tags: ["PROJ-62"] }, async () => {
  await begin(keep("night.diagram", NIGHT));
  await restartWith({ words: ["It ", "stands ", "still"], judge: () => JSON.stringify({ ask: true }) });
  await openIt();
  await thing("Loader").click();
  await send("What happens if this fails?");
  await reply().getByText("It stands still").waitFor();
  await talk().getByText("What happens if this fails?").waitFor();
  expect(azure.judged).toHaveLength(1);
  expect(JSON.stringify(azure.requests[0]!.body)).toContain("loader Loader | Checks the prices");
  await expect.poll(added).toEqual([]);

  // Only somebody who can read the file knows what they mean.
  const asked = azure.requests.length;
  await thing("Loader").click();
  const file = { name: "plan.txt", mimeType: "text/plain", buffer: Buffer.from("Split it") };
  await page.locator(".composer input[type=file]").setInputFiles(file);
  await send("Do it as in here");
  await expect.poll(() => azure.requests.length).toBeGreaterThan(asked);
  expect(azure.judged).toHaveLength(1);
});

test("nothing gets lost if something comes in between", { tags: ["PROJ-61"] }, async () => {
  const project = await begin(keep("night.diagram", NIGHT));
  let isReady = () => {};
  const ready = new Promise<void>((resolve) => (isReady = resolve));
  const judge = () => JSON.stringify({ lines: { A5: "loader Reader" }, said: "It is called Reader" });
  await restartWith({ words: ["Fine"], judge, judgeUntil: ready });
  await openIt();
  await thing("Loader").click();
  await send("Call it Reader");
  await expect.poll(() => status().allTextContents()).toEqual(["Correcting the diagram…"]);
  // They leave before it is done.
  await person("tsukibito").click();
  await page.getByRole("heading", { name: "Move the stock" }).waitFor({ state: "detached" });
  isReady();
  await page.goBack();
  await thing("Loader").waitFor();
  await expect.poll(() => message().inputValue()).toBe("Call it Reader");
  expect(await added()).toEqual(["The nightly run: Loader"]);
  const { projects } = await host.agent;
  expect(projects.versions(project, "files/night.diagram")).toHaveLength(1);

  await readyToSend();
  await message().press("Enter");
  await thing("Reader").waitFor();
  // An expert has gone on with it.
  projects.keep(project, { kind: "files", name: "night.diagram", content: { text: AGAIN }, replace: true });
  await status().getByRole("button", { name: "Undo" }).click();
  await page.getByText("files/night.diagram has changed in the meantime").waitFor();
  expect(projects.read(project, "files/night.diagram")).toBe(AGAIN);
});

test("others don't see what the user points at", { tags: ["PROJ-60", "PROJ-59"] }, async () => {
  await begin(keep("night.diagram", NIGHT));
  await openIt();
  const save = async () => {
    const saved = page.waitForEvent("download");
    await button("Hand over").click();
    await pane().getByRole("button", { name: /^Save night\.png/ }).click();
    const bytes = readFileSync(await (await saved).path());
    await page.keyboard.press("Escape");
    return bytes;
  };
  const before = await save();
  await thing("Loader").click();
  await expect.poll(pointed).toEqual(["Loader"]);
  await page.mouse.move(0, 0);
  expect((await save()).equals(before)).toBe(true);
});

test("on a narrow screen, the diagram stays while the user points at more", { tags: ["PROJ-60"] }, async () => {
  await begin(keep("night.diagram", NIGHT));
  await page.setViewportSize({ width: 390, height: 844 });
  await openIt();
  await thing("Loader").click();
  await thing("Stage Output").click();
  await expect.poll(pointed).toEqual(["Stage Output", "Loader"]);
  await pane().getByText("2 in the message").waitFor();
  await pane().getByRole("button", { name: "Say what to change" }).click();
  await expect.poll(added).toEqual(["The nightly run: Loader", "The nightly run: Output"]);
  await expect.poll(() => message().evaluate((field) => field === document.activeElement)).toBe(true);
});
