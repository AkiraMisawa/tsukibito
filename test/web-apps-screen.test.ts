import { expect, test } from "vitest";
import { WebServer } from "../server/webServer.ts";
import { message, open, page, person, send, talkTo } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { azure, desktop, post, restartWith } from "./harness.ts";
import { openView, pressAsUser } from "./view.ts";
import { startForge } from "./web-app/start.ts";

const DEV = "Instructions for dev";
const calls: Call[] = [
  { by: DEV, name: "open_repository", args: { repository: "pricer" } },
  { by: DEV, name: "start_web_app", args: { repository: "pricer", command: "node server.mjs $PORT", path: "/orders" } },
];
const use = (...steps: string[]): Call => ({ by: DEV, name: "use_web_app", args: { steps } });

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
type Place = { id: string; x: number; y: number; width: number; height: number };
type Watched = { placed: Place | null };

/** Starts the app with an expert for the web app, on the desktop unless told otherwise. */
async function begin(more: Call[], { until, inDesktop = true }: { until?: Promise<void>; inDesktop?: boolean } = {}) {
  const forge = await startForge();
  addExpert("dev", "Developer", `repositories: [${forge.address}]\n`);
  desktop.openView = openView;
  await restartWith({ words: ["It ", "works"], calls: [...calls, ...more], until });
  // The desktop app draws the page above its place. Here only that place is noted.
  const show = (picture: string) => {
    const place = (id: string, bounds: Omit<Place, "id"> | null) => {
      Object.assign(window, { placed: bounds && { id, ...bounds } });
    };
    Object.assign(window, { placed: null, desktop: { show: () => {}, place, still: async () => picture } });
  };
  if (inDesktop) await page.addInitScript(show, PIXEL);
  await open();
}

const pane = () => page.getByRole("complementary", { name: "Web app: pricer" });
const button = (name: string) => pane().getByRole("button", { name, exact: true });
/** Lets the expert have its repository, and the server run outside of a sandbox where there is none. */
async function allow(): Promise<void> {
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  if (!(await WebServer.hasSandbox())) await page.getByRole("button", { name: "Allow once", exact: true }).click();
}
const placed = () => page.evaluate(() => (window as unknown as Watched).placed);
const line = () => page.locator(".web-app-line");
const address = () => pane().getByRole("textbox", { name: "Address" });

/** Whether the page stands where the pane has its place for it */
async function isInPlace(): Promise<boolean> {
  const [place, box] = [await placed(), await pane().locator(".place").boundingBox()];
  return !!place && !!box && (["x", "y", "width", "height"] as const).every((key) => Math.abs(place[key] - box[key]) < 1);
}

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
  await expect.poll(() => address().inputValue()).toMatch(/^localhost:\d+\/$/);
  await button("Back").click();
  await expect.poll(() => address().inputValue()).toMatch(/\/orders$/);
  await button("Forward").click();
  await expect.poll(() => address().inputValue()).toMatch(/\d\/$/);
  await button("Reload").click();
  // Escape takes back what is typed, and only then closes the pane.
  const { host } = new URL(`http://${await address().inputValue()}`);
  await address().fill("example.com");
  await address().press("Escape");
  expect(await address().inputValue()).toBe(`${host}/`);
  await address().fill(`${host}/orders`);
  await address().press("Enter");
  await expect.poll(() => address().inputValue()).toBe(`${host}/orders`);
  await address().fill("https://example.com/");
  await address().press("Enter");
  await page.getByText("Only pages of this web app can be opened here.").waitFor();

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
  await button("Close").click();
  await expect.poll(() => asked.isVisible()).toBe(true);
});

test("outside of the desktop app, only the line says how it is", { tags: ["WEB-6"] }, async () => {
  await begin([], { inDesktop: false });
  await ask();
  await line().getByText("Web app pricer is running").waitFor();
  await page.getByText("It works").waitFor();
  expect([await pane().count(), await line().getByRole("button").count()]).toEqual([0, 0]);
});
