import { expect, test } from "vitest";
import type { Allowed } from "../shared/permissions.ts";
import { card, message, open, page, reply, send } from "./browser.ts";
import type { Call } from "./fake-azure.ts";
import { azure, desktop, get, restartWith } from "./harness.ts";
import { address, button, isInPlace, pane, placed, pretendDesktop } from "./pane.ts";
import { openView, pointAsUser, signInAsUser } from "./view.ts";
import { startSite } from "./web-site.ts";

const use = (...steps: string[]): Call => ({ name: "use_browser", args: { steps } });

async function begin(calls: Call[] = []): Promise<void> {
  desktop.openView = openView;
  await restartWith({ words: ["ok"], calls });
  await pretendDesktop();
  await open();
  await send("Look it up");
}

const tabs = () => pane().getByRole("navigation", { name: "Tabs" });
const names = () => tabs().getByRole("button").allTextContents().then((all) => all.filter((name) => name && name !== "×"));
const front = () => tabs().locator("[aria-current=true]").textContent();
const answer = (name: string) => card().getByRole("button", { name, exact: true });

async function goTo(written: string): Promise<void> {
  await address().fill(written);
  await address().press("Enter");
}

test("the user opens pages in tabs, without an agent", { tags: ["WEB-9"] }, async () => {
  const { site } = await startSite();
  const gone = await startSite();
  gone.stop();
  await begin();
  await reply().waitFor();
  expect(await pane().count()).toBe(0);
  await page.getByRole("button", { name: "Browser", exact: true }).click();
  await pane().getByText("Write an address above. You can open any page.").waitFor();
  // The user can write at once.
  await page.keyboard.type(site);
  await page.keyboard.press("Enter");
  await expect.poll(isInPlace).toBe(true);
  await expect.poll(names).toEqual(["Notes"]);
  expect(await address().inputValue()).toBe(site);
  const notes = (await placed())!.id;

  await button("New tab").click();
  expect(await names()).toEqual(["Notes", "New tab"]);
  await expect.poll(placed).toBeNull();
  await goTo(`${site}/days`);
  await expect.poll(names).toEqual(["Notes", "Day counts"]);
  expect(await front()).toBe("Day counts");
  await tabs().getByRole("button", { name: "Notes", exact: true }).click();
  await expect.poll(async () => (await placed())?.id).toBe(notes);
  expect(await front()).toBe("Notes");

  await goTo("not an address");
  await pane().getByRole("alert").getByText('"not an address" is no address that can be opened here.').waitFor();
  // The user can correct it, in the tab where it is written.
  expect(await address().inputValue()).toBe("not an address");
  await button("New tab").click();
  expect(await address().inputValue()).toBe("");
  expect(await pane().getByRole("alert").count()).toBe(0);
  await button("Close New tab").click();
  expect(await front()).toBe("Notes");
  await goTo(gone.site);
  await pane().getByRole("heading", { name: "The page didn't open" }).waitFor();
  await pane().getByText("ERR_CONNECTION_REFUSED").waitFor();
  await expect.poll(placed).toBeNull();
  await button("Back").click();
  await expect.poll(isInPlace).toBe(true);

  // The desktop app opens such a window in the usual browser.
  await page.evaluate(() => Object.assign(window, { open: (url: string) => (document.title = `Outside: ${url}`) }));
  await button("More").click();
  await button("Open in the usual browser").click();
  expect(await page.title()).toBe(`Outside: http://${site}/`);

  await button("Close Day counts").click();
  await expect.poll(names).toEqual(["Notes"]);
  await button("Close Notes").click();
  await expect.poll(names).toEqual(["New tab"]);
  await button("Close the browser").click();
  expect(await pane().count()).toBe(0);
});

test("the user can open another tab before a page is there", { tags: ["WEB-9"] }, async () => {
  const slow = await startSite();
  const other = await startSite("127.0.0.1");
  const answered = Promise.withResolvers<void>();
  await begin();
  await reply().waitFor();
  await page.getByRole("button", { name: "Browser", exact: true }).click();
  await goTo(other.site);
  await expect.poll(names).toEqual(["Notes"]);

  slow.hold(answered.promise);
  await button("New tab").click();
  await goTo(`${slow.site}/days`);
  await expect.poll(names).toEqual(["Notes", slow.site]);
  expect(await address().inputValue()).toBe(`${slow.site}/days`);
  await button("New tab").click();
  await address().fill("a second one");
  answered.resolve();
  await expect.poll(names).toEqual(["Notes", "Day counts", "New tab"]);
  expect(await address().inputValue()).toBe("a second one");
  expect(await front()).toBe("New tab");
});

test("the user allows a site, and then what changes something there", { tags: ["WEB-10", "WEB-9", "SAFE-16", "SAFE-17"] }, async () => {
  const { site, address, done } = await startSite();
  await begin([use(`open ${address}`), use("type {Note} Act/365", "press Save")]);
  await card().getByText("May I use this site in the browser?").waitFor();
  await card().getByText(`${address}/`).waitFor();
  await card().getByText("I open and read pages there, and follow links.").waitFor();
  await card().getByText(`"Always" holds for all of ${site} and for every expert and project`).waitFor();
  const buttons = ["Allow once", "Allow for this request", "Always allow", "Deny", "Say why not"];
  expect(await card().getByRole("button").allTextContents()).toEqual(buttons);
  await answer("Always allow").click();

  await card().getByText("May I do this on the site?").waitFor();
  expect(await card().getByRole("listitem").allTextContents()).toEqual(["Write into “Note”: Act/365", "Press “Save”"]);
  expect(await card().getByRole("button").allTextContents()).toEqual(["Allow", "Deny", "Say why not"]);
  // The page stands beside the question.
  await expect.poll(isInPlace).toBe(true);
  await pane().getByText("tsukibito: waits for your answer").waitFor();
  expect(done).toEqual([]);
  await answer("Allow").click();
  await reply().waitFor();
  expect(done).toEqual(["/save Act/365"]);
  await page.locator(".browser-line").getByText(`In the browser: ${site}`).waitFor();

  expect(await get<Allowed[]>("/api/permissions")).toMatchObject([{ kind: "browser", target: site }]);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Permissions", exact: true }).click();
  const allowed = page.getByRole("listitem").filter({ hasText: `${site} in the browser, to read it` });
  await allowed.getByRole("button", { name: "Take back" }).click();
  await allowed.getByText("Taken back", { exact: true }).waitFor();
  expect(await get<Allowed[]>("/api/permissions")).toEqual([]);
});

test("the user signs in beside the conversation, and the agent goes on", { tags: ["WEB-11"] }, async () => {
  const { site, address } = await startSite();
  await begin([use(`open ${address}/private`), use("signin")]);
  await page.getByRole("button", { name: "Browser", exact: true }).click();
  await button("Close the browser").click();
  await answer("Allow once").click();
  await card().getByText(`Please sign in to ${site}`).waitFor();
  // It comes back for that after the user has closed it.
  await expect.poll(isInPlace).toBe(true);
  await pane().getByText("Sign in here. tsukibito doesn't see what you write.").waitFor();
  expect(await card().getByRole("button").allTextContents()).toEqual(["I have signed in", "Go on without it"]);
  await signInAsUser((await placed())!.id);
  await expect.poll(names).toEqual(["Limits"]);
  expect(JSON.stringify(azure.requests.at(-1)!.body)).not.toContain("Tokyo has 30.");
  await button("Give back to tsukibito").click();
  await reply().waitFor();
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain("Tokyo has 30.");
});

test("the user points at parts of a page for the next message", { tags: ["WEB-12", "PROJ-41"] }, async () => {
  const { site, address: start } = await startSite();
  await begin();
  await reply().waitFor();
  await page.getByRole("button", { name: "Browser", exact: true }).click();
  expect(await button("Point at a part").isDisabled()).toBe(true);
  await goTo(site);
  await expect.poll(isInPlace).toBe(true);
  const added = page.locator("footer .part");

  await button("Point at a part").click();
  await pane().getByText("Press the part of the page that your message is about.").waitFor();
  await pointAsUser((await placed())!.id, "Delete all");
  await added.getByText(`${site}: Delete all`).waitFor();
  await button("Point at a part").click();
  await pointAsUser((await placed())!.id, "Save");
  await expect.poll(() => added.count()).toBe(2);
  // Escape ends only the pointing at first.
  await button("Point at a part").click();
  await page.keyboard.press("Escape");
  await button("Point at a part").waitFor();
  await expect.poll(isInPlace).toBe(true);

  await page.getByRole("button", { name: `Take ${site} out of the message` }).last().click();
  await message().fill("Make it red");
  await message().press("Enter");
  await expect.poll(() => reply().count()).toBe(2);
  const part = `<from-page address="${start}/" at="button#delete">\nDelete all\n</from-page>\nMake it red`;
  expect(JSON.stringify(azure.requests.at(-1)!.body)).toContain(JSON.stringify(part).slice(1, -1));
  const sent = page.locator(".message.user blockquote");
  await sent.getByText("Delete all").waitFor();
  await page.reload();
  await sent.getByText("Delete all").waitFor();
  await sent.getByText(site).waitFor();
});
