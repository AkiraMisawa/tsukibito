import { expect, test } from "vitest";
import { WebServer } from "../server/webServer.ts";
import { message, open, page, person, send, talkTo } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { azure, desktop, post, restartWith } from "./harness.ts";
import { address, button, isInPlace, pane, PIXEL, placed, pretendDesktop } from "./pane.ts";
import { openView, pressAsUser } from "./view.ts";
import { startForge } from "./web-app/start.ts";

const DEV = "Instructions for dev";
const calls: Call[] = [
  { by: DEV, name: "open_repository", args: { repository: "pricer" } },
  { by: DEV, name: "start_web_app", args: { repository: "pricer", command: "node server.mjs $PORT", path: "/orders" } },
];
const use = (...steps: string[]): Call => ({ by: DEV, name: "use_browser", args: { steps } });

/** Starts the app with an expert for the web app, on the desktop unless told otherwise. */
async function begin(more: Call[], { until, inDesktop = true }: { until?: Promise<void>; inDesktop?: boolean } = {}) {
  const forge = await startForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  desktop.openView = openView;
  await restartWith({ words: ["It ", "works"], calls: [...calls, ...more], until });
  if (inDesktop) await pretendDesktop();
  await open();
}

/** Lets the expert have its repository, and the server run outside of a sandbox where there is none. */
async function allow(): Promise<void> {
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  if (!(await WebServer.hasSandbox())) await page.getByRole("button", { name: "Allow once", exact: true }).click();
}
const line = () => page.locator(".browser-line");

async function ask(): Promise<void> {
  await talkTo("Developer");
  await send("Try it");
  await allow();
}

test("the user looks on, takes the page over and gives it back", { tags: ["WEB-6", "WEB-7"] }, async () => {
  const { promise: until, resolve: goOn } = Promise.withResolvers<void>();
  await begin([use("wait plain pressed", "press Delete")], { until });
  await ask();
  await pane().getByText("Developer: waits for “plain pressed”").waitFor();
  await line().getByText("Web app pricer is running").waitFor();
  await expect.poll(isInPlace).toBe(true);
  expect(await address().inputValue()).toMatch(/^localhost:\d+\/orders$/);

  await pressAsUser((await placed())!.id, "Plain text");
  await pane().getByText("You have the page. Developer waits.").waitFor();
  await button("Give back to Developer").click();
  await expect.poll(() => JSON.stringify(azure.requests.at(-1)!.body)).toContain('from \\"press Delete\\" on were not taken');
  await button("Take over").click();
  await pane().getByText("You have the page. Developer waits.").waitFor();
  goOn();
  await pane().getByText("Try it yourself. Developer sees the page as you leave it.").waitFor();
  expect(await button("Give back to Developer").count()).toBe(0);
});

test("the user goes to other pages, and stops and starts the server", { tags: ["WEB-6", "WEB-8"] }, async () => {
  await begin([]);
  await ask();
  await pane().getByText("Try it yourself").waitFor();
  expect(await button("Back").isDisabled()).toBe(true);
  await address().fill("/");
  await address().press("Enter");
  await expect.poll(() => address().inputValue()).toMatch(/^localhost:\d+$/);
  await button("Back").click();
  await expect.poll(() => address().inputValue()).toMatch(/\/orders$/);
  await button("Forward").click();
  await expect.poll(() => address().inputValue()).toMatch(/\d$/);
  await button("Reload").click();
  // Escape takes back what is typed, and only then closes the pane.
  const host = await address().inputValue();
  await address().fill("example.com");
  await address().press("Escape");
  expect(await address().inputValue()).toBe(host);
  await address().fill(`${host}/orders`);
  await address().press("Enter");
  await expect.poll(() => address().inputValue()).toBe(`${host}/orders`);
  await address().fill("no address");
  await address().press("Enter");
  await page.getByText('"no address" is no address that can be opened here.').waitFor();

  const width = pane().getByRole("combobox", { name: "Width of the page" });
  await width.selectOption("390 Phone");
  await expect.poll(() => width.inputValue()).toBe("390");
  await width.selectOption("As wide as here");
  await expect.poll(() => width.inputValue()).toBe("");

  // A menu would be behind the page, so a picture takes its place.
  await expect.poll(isInPlace).toBe(true);
  await button("More").click();
  await expect.poll(placed).toBeNull();
  expect(await pane().locator(".place img").getAttribute("src")).toBe(PIXEL);
  await button("Messages of the server").click();
  await expect.poll(isInPlace).toBe(true);
  await pane().getByRole("region", { name: "Messages of the server" }).getByText("Ready on").waitFor();

  await button("More").click();
  await button("Stop the server").click();
  await pane().getByRole("heading", { name: "pricer has stopped" }).waitFor();
  await line().getByText("Web app pricer has stopped").waitFor();
  expect(await placed()).toBeNull();
  await button("Start").click();
  await expect.poll(isInPlace).toBe(true);
  await button("More").click();
  await button("Close the messages").click();
  expect(await pane().getByRole("region").count()).toBe(0);
});

test("the page stays closed until the user opens it again", { tags: ["WEB-6"] }, async () => {
  await begin([]);
  await ask();
  await expect.poll(isInPlace).toBe(true);
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect.poll(isInPlace).toBe(true);
  await message().press("Escape");
  await expect.poll(placed).toBeNull();
  await line().getByRole("button", { name: "Open beside" }).click();
  await expect.poll(isInPlace).toBe(true);
  expect(await line().getByRole("button").count()).toBe(0);
  // It goes on without the screen, and is there again with it.
  await page.reload();
  await expect.poll(isInPlace).toBe(true);
});

test("in the thread of a project, it opens when the user wants it", { tags: ["WEB-6"] }, async () => {
  const thread = { expert: "dev", title: "Missing limits", message: "Add the limits" };
  await begin([]);
  await restartWith({ words: ["ok"], calls: [{ by: "Like the manager of an entertainer", name: "ask_expert", args: thread }, ...calls] });
  await post("/api/projects", { name: "Limits" });
  await page.reload();
  await person("Limits").click();
  await page.getByText("What comes first for").waitFor();
  await send("Where are the limits?");
  await page.getByRole("complementary", { name: "Threads, tasks and files" }).getByText("Missing limits").click();
  await allow();
  await line().getByText("is running").waitFor();
  expect(await pane().count()).toBe(0);
  await line().getByRole("button", { name: "Open beside" }).click();
  await expect.poll(isInPlace).toBe(true);
  // The thread takes the place of the project's conversation meanwhile.
  const asked = page.locator(".message.user", { hasText: "Where are the limits?" });
  expect(await asked.isVisible()).toBe(false);
  await button("Close the browser").click();
  await expect.poll(() => asked.isVisible()).toBe(true);
});

test("outside of the desktop app, only the line says how it is", { tags: ["WEB-6"] }, async () => {
  await begin([], { inDesktop: false });
  await ask();
  await line().getByText("Web app pricer is running").waitFor();
  await page.getByText("It works").waitFor();
  expect([await pane().count(), await line().getByRole("button").count()]).toEqual([0, 0]);
});

test("the user sees what was tried, and the page at that moment", { tags: ["WEB-13"] }, async () => {
  const problem = { text: "An empty name found nothing", picture: 1 };
  const trials = [
    { what: "Find lists the limits", works: true, picture: 2, problem },
    { what: "Delete asks first", works: false, picture: 2, problem: { text: "It deletes at once" } },
  ];
  await begin([use("press Find"), { by: DEV, name: "show_trials", args: { trials } }]);
  await ask();
  const list = page.getByRole("region", { name: "Tried on the page" });
  await expect.poll(() => list.getByRole("listitem").allInnerTexts()).toEqual([
    "Find lists the limits\n\nAn empty name found nothing Corrected, and tried again",
    "Delete asks first\n\nIt deletes at once",
  ]);
  expect(await list.getByRole("img").evaluateAll((marks) => marks.map((mark) => mark.ariaLabel))).toEqual(["Works", "Doesn't work"]);

  const then = page.getByRole("complementary", { name: "Tried on the page" });
  const isLoaded = () => then.getByRole("img").evaluate((image: HTMLImageElement) => image.naturalWidth > 100);
  await list.getByRole("button", { name: "Find lists the limits" }).click();
  await then.getByText("The page when this was tried: Find lists the limits").waitFor();
  await expect.poll(isLoaded).toBe(true);
  // The picture stands where the page was.
  await expect.poll(placed).toBeNull();
  await list.getByRole("button", { name: "An empty name found nothing" }).click();
  await then.getByText("The page when this was wrong: An empty name found nothing").waitFor();
  await then.getByRole("button", { name: "Back to the page" }).click();
  await expect.poll(isInPlace).toBe(true);
  expect(await then.count()).toBe(0);

  // Later, and in any browser
  await restartWith({ words: ["ok"] });
  await page.reload();
  await list.getByRole("button", { name: "Delete asks first" }).click();
  await expect.poll(isLoaded).toBe(true);
  expect(await then.getByRole("button", { name: "Back to the page" }).count()).toBe(0);
  await page.keyboard.press("Escape");
  await expect.poll(() => then.count()).toBe(0);
});
