import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { readTable } from "../server/origins.ts";
import { writeSpreadsheet } from "../server/spreadsheets.ts";
import type { FileVersion } from "../shared/projects.ts";
import { message, page, paste } from "./browser.ts";
import { addGivenFolder } from "./folders.ts";
import { azure, host } from "./harness.ts";
import { begin, keep, pane, talk, versions } from "./results.ts";

const GAPS = "Desk,Gap\nRates,4\nCredit,-7\n";
const DAYS = "Day,HPL,RTPL\n2026-12-01,4,5\n2026-12-02,6,2\n";
const REPORT = `# Gaps

Credit has the larger gap.

![By desk](gaps.csv)

![Both ways](days.csv?x=Day&y=HPL,RTPL)
`;

const cell = (text: string) => pane().getByRole("gridcell", { name: text, exact: true });
const chart = () => pane().locator(".ex-chart-svg");
const takeOut = () => page.getByRole("button", { name: "Take Gaps out of the message" });
const button = (name: string) => pane().getByRole("button", { name, exact: true });

test("a report shows tables and charts of other files", { tags: ["PROJ-44", "PROJ-45"] }, async () => {
  await begin(
    keep("gaps.csv", GAPS),
    keep("days.csv", DAYS),
    keep("report.md", REPORT),
    keep("gaps.csv", GAPS.replace("-7", "-9")),
    keep("report.md", `${REPORT}\n![Lost](lost.csv)\n\n![Odd](gaps.csv?x=Day)\n\nSee ![the gaps](gaps.csv).\n`),
  );
  const heard = JSON.stringify(azure.requests.at(-1)!.body);
  expect(heard).toContain("lost.csv can't be shown: files/lost.csv doesn't exist any more.");
  expect(heard).toContain(`gaps.csv can't be shown: There is no column \\"Day\\"`);
  expect(heard).toContain("Saved as files/gaps.csv\\nfiles/report.md shows it. Check that its text still holds");

  await talk().getByRole("link", { name: /^Gaps/ }).click();
  await cell("-9").waitFor();
  await chart().getByRole("button", { name: "RTPL" }).waitFor();
  await pane().getByText('Could not show "Lost": files/lost.csv doesn\'t exist any more.').waitFor();
  await pane().getByText('Could not draw "Odd": There is no column "Day".', { exact: false }).waitFor();
  // The expert has saved both with the same request.
  expect(await pane().getByText("The text is older").count()).toBe(0);
  // Within a sentence, there is no place for a table.
  expect(await pane().getByRole("link", { name: "the gaps" }).getAttribute("href")).toMatch(/gaps\.csv$/);

  await versions().selectOption("1");
  await cell("-7").waitFor();
  await button("What changed").waitFor({ state: "detached" });
  await versions().selectOption("2");
  await cell("-9").waitFor();
  await button("What changed").click();
  await pane().locator(".part.new").first().waitFor();
  expect(await chart().count()).toBe(0);
  await button("What changed").click();
  await chart().waitFor();

  await pane().getByRole("link", { name: "days.csv" }).click();
  await pane().getByRole("gridcell", { name: "2026-12-02" }).waitFor();
});

test("new numbers ask for a new text", { tags: ["PROJ-45", "PROJ-44"] }, async () => {
  const given = addGivenFolder();
  const path = given("gaps.csv", GAPS);
  const project = await begin(keep("report.md", "# Gaps\n\nCredit is worse.\n\n![By desk](gaps.xlsx?sheet=Sum)\n"));
  const text = `=== Sum ===\nAll,Share\n=SUM(Data!B:B),=Data!B2/8 {0.0%}\n=== Data: ${path} ===`;
  const { bytes, origins } = await writeSpreadsheet(text, undefined, { origins: [], read: readTable });
  const { projects } = await host.agent;
  const [{ chatId, updatedAt }] = projects.versions(project, "files/report.md") as [FileVersion];
  const saveGaps = (chatId?: string) =>
    projects.keep(project, { kind: "files", name: "gaps.xlsx", content: { bytes }, replace: true, origins, chatId });
  await expect.poll(() => new Date().toISOString() > updatedAt).toBe(true);
  saveGaps(chatId);
  await talk().getByRole("link", { name: /^Gaps/ }).click();
  await cell("-3").waitFor();
  await cell("50.0%").waitFor();
  const older = pane().getByText("The text is older than what it shows from gaps.xlsx.");
  // Whoever has written the text knows these numbers.
  expect(await older.count()).toBe(0);

  given("gaps.csv", GAPS.replace("4", "6"));
  await button("Read again").click();
  await cell("-1").waitFor();
  await cell("75.0%").waitFor();
  await older.waitFor();
  // What the user has begun to write stays.
  await message().fill("Hello");
  await button("Have the text updated").click();
  await takeOut().waitFor();
  expect(await message().inputValue()).toBe("Hello");
  await takeOut().click();
  await message().fill("");
  await button("Have the text updated").click();
  await expect.poll(() => message().inputValue()).toMatch(/^The numbers in gaps\.xlsx have changed\./);
  await page.keyboard.press("Enter");
  const sent = () => azure.requests.map(({ body }) => JSON.stringify(body)).findLast((body) => body.includes("The numbers in gaps.xlsx"));
  await expect.poll(sent).toContain('<whole-file name=\\"files/report.md\\"/>');

  // The user's own words are as new as it gets.
  const correct = async (text: string) => {
    const { updatedAt } = projects.versions(project, "files/report.md")[0]!;
    await projects.correct(project, "files/report.md", `# Gaps\n\n${text}\n\n![By desk](gaps.xlsx?sheet=Sum)\n`, updatedAt);
    await pane().getByText(text).waitFor();
    await older.waitFor({ state: "detached" });
  };
  await correct("Fine.");
  saveGaps("other");
  await cell("-3").waitFor();
  await older.waitFor();
  await correct("Fine again.");
  await button("Read again").click();
  await cell("-1").waitFor();
  await older.waitFor();
});

test("charts are pictures for others", { tags: ["PROJ-44", "PROJ-29", "PROJ-43"] }, async () => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await begin(keep("gaps.csv", GAPS), keep("days.csv", DAYS), keep("report.md", REPORT));
  // A mail has a light ground.
  await page.emulateMedia({ colorScheme: "dark" });
  await talk().getByRole("link", { name: /^Gaps/ }).click();
  await cell("-7").waitFor();
  await chart().getByRole("button", { name: "RTPL" }).waitFor();
  const saved = page.waitForEvent("download");
  await button("Hand over").click();
  await pane().getByRole("button", { name: /^Save report\.html/ }).click();
  const file = readFileSync(await (await saved).path(), "utf8");
  expect(file).toContain('<img src="data:image/png;base64,');
  expect(file).not.toContain("stylesheet");

  // Other elements, for which no picture has been made yet
  await pane().getByRole("link", { name: "days.csv" }).click();
  await chart().waitFor({ state: "detached" });
  await page.goBack();
  await chart().getByRole("button", { name: "RTPL" }).waitFor();
  await pane().getByRole("button", { name: "Copy as shown" }).click();
  await pane().getByRole("button", { name: "Copied" }).waitFor();
  const { html } = await paste();
  expect(html).toMatch(/By desk<\/figcaption>|By desk<\/div>/);
  expect(html).toMatch(/<td [^>]*>-7<\/td>/);
  const [picture] = html.match(/data:image\/png;base64,[^"]+/) ?? [];
  const lightest = await page.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let drawn = 0;
    let dark = 0;
    for (let at = 0; at < data.length; at += 4) {
      if (data[at + 3]! < 250) continue;
      drawn++;
      if (data[at]! + data[at + 1]! + data[at + 2]! < 150) dark++;
    }
    return { drawn: drawn > 1000, dark: dark > 100 };
  }, picture!);
  expect(lightest).toEqual({ drawn: true, dark: true });
});

test("a report shows a diagram as others get it", { tags: ["PROJ-66", "PROJ-45", "PROJ-59"] }, async () => {
  const night = `# The nightly run
stage Input, outside
  market Market data | Closing prices | Vendor feed
stage Compute
  worker Risk run | Takes the next job | Python
market -> worker
main market worker
chart worker ../files/days.csv?x=Day&y=HPL
worker -> printer
`;
  const report = "# Night\n\n![How it runs](../files/night.diagram)\n\nSee ![it](../files/night.diagram).\n\n![Lost](lost.diagram)\n";
  const project = await begin(
    ...[keep("days.csv", DAYS), keep("night.diagram", night), keep("report.md", report)],
    keep("night.diagram", night.replace("Risk run", "Risk run x8")),
  );
  const heard = JSON.stringify(azure.requests.at(-1)!.body);
  expect(heard).toContain("lost.diagram can't be shown: files/lost.diagram doesn't exist any more.");
  expect(heard).toContain("files/report.md shows it. Check that its text still holds");
  const { projects } = await host.agent;
  // What the user has chosen for their work is nobody else's business.
  projects.changeLook(project, "files/night.diagram", { use: "work", colours: "stage" });

  await talk().getByRole("link", { name: /^Night/ }).click();
  const drawing = pane().getByRole("group", { name: "How it runs" });
  await drawing.getByText("×8").waitFor();
  const texts = () => drawing.locator("text").allTextContents();
  // The chart in a part is found from where the diagram is.
  await expect.poll(texts).toEqual(expect.arrayContaining(["Closing prices", "12/1"]));
  expect(await texts()).not.toContain("Python");
  expect(await pane().locator(".diagram").getAttribute("data-colours")).toBe("main");
  await pane().getByText("Line 9 is left out").waitFor();
  await pane().getByText('Could not show "Lost": files/lost.diagram doesn\'t exist any more.').waitFor();
  expect(await pane().getByRole("link", { name: "it", exact: true }).getAttribute("href")).toMatch(/night\.diagram$/);
  expect(await pane().getByRole("button", { name: "For work" }).count()).toBe(0);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button("Copy as shown").click();
  await button("Copied").waitFor();
  const { html } = await paste();
  // The title stands above the picture already.
  expect(html).toMatch(/How it runs<\/figcaption>|How it runs<\/div>/);
  expect(html).toMatch(/<img src="data:image\/png;base64,[^"]+"/);
});
