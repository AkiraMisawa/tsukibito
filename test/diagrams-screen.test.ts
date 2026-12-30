import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test } from "vitest";
import { card, open, page, person, send } from "./browser.ts";
import { addGivenFolder } from "./folders.ts";
import { azure, host, post, restartWith } from "./harness.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const NIGHT = `# The nightly run
stage Input, outside
  market Market data | Closing prices | Vendor feed
stage Compute
  worker Risk run x8 | Takes the next job | Python
stage Output
  results Results | Kept by version | PostgreSQL
market -> worker | reads at 9 pm
worker -> results | writes
main market worker results
chart worker run.csv?x=Time&y=Left
`;
const RUN = "Time,Left\n21:00,1234\n22:00,600\n23:00,0\n";
const SIZE = "Day,GB\n2026-12-01,4\n2026-12-02,\n2026-12-03,5.5\n";

const drawing = () => pane().getByRole("group", { name: "The nightly run" });
const texts = () => drawing().locator("text").allTextContents();
const button = (name: string) => pane().getByRole("button", { name, exact: true });
const choice = (name: string) => pane().getByRole("combobox", { name, exact: true });
const lines = () => pane().locator(".notice li").allTextContents();
const colours = () => pane().locator(".diagram").getAttribute("data-colours");
/** Whether the first stage stands beside the second one */
const isBeside = async () => {
  const [first, second] = await Promise.all(["Input", "Compute"].map((name) => drawing().getByText(name).boundingBox()));
  return Math.abs(first!.y - second!.y) < 2;
};
const openIt = () => talk().getByRole("link", { name: /^The nightly run/ }).click();

test("a diagram is drawn from its text, and says what it leaves out", { tags: ["PROJ-55", "PROJ-56", "PROJ-58"] }, async () => {
  const broken = `${NIGHT}worker -> printer | prints\nchart market photo.png\nchart results run.csv?y=Gone\n`;
  await begin(keep("run.csv", RUN), keep("night.diagram", NIGHT), keep("night.diagram", broken), keep("empty.diagram", "# Nothing\n"));
  const heard = JSON.stringify(azure.requests.map(({ body }) => body));
  expect(heard).toContain("Line 12 is left out, there is no part printer: worker -> printer | prints");
  expect(heard).toContain("photo.png is no CSV or Excel file of the project");
  expect(heard).toContain(`run.csv can't be shown: There is no column \\"Gone\\"`);
  expect(heard).toContain("There is no part to draw");

  await openIt();
  await drawing().getByText("Risk run").waitFor();
  expect(await texts()).toEqual(expect.arrayContaining(["Input", "Market data", "×8", "Python", "reads at 9 pm"]));
  await expect.poll(async () => (await lines()).toSorted()).toEqual([
    'Could not show "photo.png": This is no CSV or Excel file of the project.',
    expect.stringMatching(/^Could not show "run\.csv\?y=Gone": There is no column "Gone"/),
    "Line 12 is left out: there is no part “printer”. “worker -> printer | prints”",
  ]);
  await versions().selectOption("1");
  await expect.poll(lines).toEqual([]);
  await versions().selectOption("2");
  // To compare or to rewrite it, one has to see its text.
  await button("What changed").click();
  await drawing().waitFor({ state: "detached" });
  await pane().getByText("prints").waitFor();
  await button("What changed").click();
  await drawing().waitFor();
  await button("Rewrite").click();
  const field = pane().getByRole("textbox", { name: "The nightly run" });
  await field.fill(NIGHT.replace("Results |", "Reports |"));
  await button("Save").click();
  await drawing().getByText("Reports").waitFor();
  expect(await lines()).toEqual([]);

  await page.goBack();
  await talk().getByRole("link", { name: /^Nothing/ }).click();
  await expect.poll(lines).toEqual(["There is nothing to draw in this file."]);
  await button("Hand over").click();
  await pane().getByRole("link", { name: "Choose a shared folder" }).waitFor();
  expect(await pane().getByRole("button", { name: /^Save .*png/ }).count()).toBe(0);
});

test("the user chooses how a diagram looks", { tags: ["PROJ-57", "PROJ-58", "PROJ-55"] }, async () => {
  const night = `${NIGHT}chart results size.csv?bars\n`;
  const project = await begin(keep("run.csv", RUN), keep("size.csv", SIZE), keep("night.diagram", night));
  await openIt();
  await drawing().getByText("Python").waitFor();
  const { projects } = await host.agent;
  const saved = () => projects.files(project).find(({ file }) => file === "files/night.diagram")!.look;
  expect(await colours()).toBe("none");
  await pane().getByRole("checkbox", { name: "Technology" }).uncheck();
  await expect.poll(texts).not.toContain("Python");
  await button("To show others").click();
  await expect.poll(colours).toBe("main");
  // The highest value, and the first and the last time
  await expect.poll(texts).toEqual(expect.arrayContaining(["1.23K", "21:00", "23:00", "5.5", "12/1", "12/3"]));
  await choice("Colours").selectOption("A colour for each stage");
  await expect.poll(colours).toBe("stage");
  await choice("Direction").selectOption("Left to right");
  await expect.poll(isBeside).toBe(true);
  await choice("Direction").selectOption("Top to bottom");
  await expect.poll(isBeside).toBe(false);
  const size = () => drawing().getByText("Risk run").evaluate((text) => Number(text.getAttribute("font-size")));
  const before = await size();
  await choice("Size of the text").selectOption("Large text");
  await expect.poll(size).toBeGreaterThan(before);
  const look = { use: "show", work: { tech: false }, show: { colours: "stage", direction: "down", size: "large" } };
  await expect.poll(saved).toEqual(look);
  expect(projects.read(project, "files/night.diagram")).toBe(night);

  await page.reload();
  await expect.poll(colours).toBe("stage");
  await button("For work").click();
  await expect.poll(colours).toBe("none");
  await expect.poll(texts).toContain("Closing prices");
  expect(await texts()).not.toContain("Python");
  // On a narrow screen, it goes down by itself.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(isBeside).toBe(false);
});

test("tsukibito changes how a diagram looks when the user says so", { tags: ["PROJ-57", "OP-8"] }, async () => {
  await begin(keep("run.csv", RUN), keep("night.diagram", NIGHT));
  await openIt();
  await drawing().getByText("Python").waitFor();
  expect(await colours()).toBe("none");
  const value = JSON.stringify({ file: "files/night.diagram", use: "show", direction: "down" });
  const steps = [{ do: "more", to: "POST /api/projects/stock/look", value }];
  await restartWith({ words: ["Done."], calls: [{ name: "operate_app", args: { steps } }] });
  await send("I want to show the drawing to others, from top to bottom");
  await card().getByText("Change how a diagram looks").waitFor();
  await card().getByText("from top to bottom").waitFor();
  await card().getByRole("button", { name: "Allow", exact: true }).click();
  await expect.poll(colours).toBe("main");
  expect(await isBeside()).toBe(false);
  expect(await button("To show others").getAttribute("aria-pressed")).toBe("true");
});

test("for others, a diagram is a picture", { tags: ["PROJ-59", "PROJ-43", "PROJ-29"] }, async () => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await begin(keep("run.csv", RUN), keep("night.diagram", NIGHT));
  await page.emulateMedia({ colorScheme: "dark" });
  await openIt();
  await button("To show others").click();
  await expect.poll(texts).toContain("1.23K");
  const saved = page.waitForEvent("download");
  await button("Hand over").click();
  await pane().getByRole("button", { name: /^Save night\.png/ }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("night.png");
  const bytes = readFileSync(await download.path());
  await page.keyboard.press("Escape");
  await button("Copy as shown").click();
  await button("Copied").waitFor();
  const [html, text] = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    return Promise.all(["text/html", "text/plain"].map(async (type) => (await item!.getType(type)).text()));
  });
  // Nothing of what stands around it
  expect(html!.replace(/^.*?<div[^>]*>|<\/div>.*$/gs, "")).toMatch(/^<p><img src="data:image\/png;base64,[^"]+" width="\d+" height="\d+"><\/p>$/);
  expect(text).toBe(NIGHT);
  expect(html).toContain(bytes.toString("base64"));

  /** The colours of the picture, with how often each is there */
  const seen = await page.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const pen = canvas.getContext("2d")!;
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height);
    const counts: Record<string, number> = {};
    for (let at = 0; at < data.length; at += 4) {
      const colour = [...data.slice(at, at + 4)].join(" ");
      counts[colour] = (counts[colour] ?? 0) + 1;
    }
    return { counts, pixels: image.width * image.height };
  }, `data:image/png;base64,${bytes.toString("base64")}`);
  // A light ground, dark texts, and the main way in its light colour
  expect(seen.counts["255 255 255 255"]! / seen.pixels).toBeGreaterThan(0.6);
  expect(seen.counts["23 25 28 255"]).toBeGreaterThan(100);
  expect(seen.counts["43 120 214 255"]).toBeGreaterThan(100);
});

test("a diagram that is used in place is drawn, too", { tags: ["PROJ-55", "PROJ-49"] }, async () => {
  const path = addGivenFolder()("night.diagram", NIGHT);
  await post("/api/projects", { name: "Move the stock", folders: [dirname(path)] });
  await open();
  await person("Move the stock").click();
  await pane().getByRole("link", { name: "Files", exact: true }).click();
  await pane().locator(".stored").getByRole("link").click();
  await pane().getByRole("link", { name: /^night\.diagram/ }).click();
  await pane().getByRole("group", { name: "night.diagram" }).getByText("Risk run").waitFor();
  await button("To show others").click();
  await expect.poll(colours).toBe("main");
  // Nobody knows which file its chart is of.
  expect(await pane().getByRole("checkbox").count()).toBe(2);
});
