import { expect, onTestFinished, test } from "vitest";
import { describePage } from "../server/pageText.ts";
import { type OpenView, WebPage } from "../server/webPage.ts";
import { openView } from "./view.ts";
import { serveWebApp } from "./web-app/start.ts";

async function openPage(path = "/"): Promise<WebPage> {
  const page = await WebPage.open(openView, { only: await serveWebApp() }, path);
  onTestFinished(() => page.close());
  return page;
}

/** The number that the text of the page has for a field or a button */
async function numberOf(page: WebPage, name: string): Promise<string> {
  const line = (await page.read()).split("\n").find((one) => one.includes(`"${name}"`))!;
  return /\[(\d+)\]/.exec(line)![1]!;
}

const reasonOf = (page: WebPage, step: string) => page.do(step).then(() => "", ({ message }: Error) => message);

test("a page is read as text, with numbers for what can be operated", { tags: ["WEB-5"] }, async () => {
  const page = await openPage("/orders");
  const text = (await page.read()).replace(/\[\d+\]/g, "[n]");
  expect(text).toBe(`/orders "Limits"
# Limits of today
Read the [n] link "orders" first.
[n] textbox "Name"
[n] combobox "Kind" = "Rates" (closed) of "Rates", "Shares"
[n] date "Day"
[n] textbox "Note" = "old note"
[n] checkbox "Only open ones"
[n] button "File" = "No file chosen"
[n] textbox "Fixed" = "1"
[n] button "Find"
[n] button "Delete"
[n] button "Fail"
[n] button "Bare"
Plain text
Missing
Later
Elsewhere
Leave
Long
| Desk | Limit |
| Tokyo | 30 [n] button "More" |
- First
  - Below it
image "A chart"`);
});

test("an expert fills in a form", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  await page.do(`type ${await numberOf(page, "Name")} Kawa`);
  await page.do(`type ${await numberOf(page, "Kind")} Shares`);
  await page.do(`type ${await numberOf(page, "Day")} 2026-12-29`);
  await page.do(`type ${await numberOf(page, "Note")}`);
  await page.do(`press ${await numberOf(page, "Only open ones")}`);
  await page.do("press Find");
  // The answer takes a moment, and the page is read only then.
  const filled = { name: "Kawa", kind: "eq", day: "2026-12-29", note: "", open: true };
  expect(await page.read()).toContain(`Loaded late: ${JSON.stringify(filled)}`);

  await page.do(`type ${await numberOf(page, "Name")} Sato`);
  await page.do("key Enter");
  expect(await page.read()).toContain("entered Sato");
  await page.do("key Control+k");
  expect(await page.read()).toContain("shortcut");
});

test("what has no number is pressed by its text", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  await page.do("press Plain");
  expect(await page.read()).toContain("plain pressed");
  // It has no size, as a field behind a prettier one.
  await page.do(`press ${await numberOf(page, "Bare")}`);
  expect(await page.read()).toContain("bare pressed");
  await page.do("press orders");
  expect(await page.read()).toContain('/orders "Limits"');
});

test("an expert learns why a step isn't possible", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  const type = async (name: string, text: string) => reasonOf(page, `type ${await numberOf(page, name)} ${text}`);
  expect(await type("Fixed", "2")).toBe("It can't be changed");
  expect(await type("File", "a.txt")).toBe("Files can't be chosen here");
  expect(await type("Find", "a")).toBe("It takes no text");
  expect(await type("Kind", "Bonds")).toBe("It has no such option");
  expect(await type("Day", "tomorrow")).toContain("It doesn't take this value");
  expect(await reasonOf(page, "type Name Kawa")).toContain("Say where to type");
  expect(await reasonOf(page, "press 99999")).toContain("Nothing on the page has the number 99999");
  expect(await reasonOf(page, "press Bonds")).toBe('Nothing on the page says "Bonds"');
  expect(await reasonOf(page, "key Return")).toContain('There is no key "Return"');
  expect(await reasonOf(page, "wait")).toContain("Say which text to wait for");
  expect(await reasonOf(page, "look 1")).toContain('There is no step "look"');
  await expect(page.open("https://example.com/")).rejects.toThrow("not part of the web app");
  await expect(page.read(2)).rejects.toThrow("only 1 part");
});

test("an expert learns what goes wrong on a page", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  await page.do("press Fail");
  const [warning, error, ...rest] = page.takeMessages();
  expect(warning).toBe("warning: Watch out 7");
  expect(error).toContain("No limit for Osaka");
  expect(rest).toEqual([]);
  expect(page.takeMessages()).toEqual([]);
  expect(await page.read()).toContain('dialog "Sure?":\n  [');
  expect(await reasonOf(page, "press Find")).toContain('Something else is above Find: <div id="cover">');
  await page.do("press Close");
  expect(await reasonOf(page, "press Find")).toBe("");
  await page.do("press Missing");
  expect(page.takeMessages()).toEqual([expect.stringMatching(/404 .*\(\/missing\)$/)]);
  await expect(page.open("/missing")).rejects.toThrow("/missing didn't open");
});

test("a question of a page is answered without the user", { tags: ["WEB-4"] }, async () => {
  const page = await openPage();
  await page.do("press Delete");
  expect(await page.read()).toContain("deleted");
  expect(page.takeMessages()).toEqual(['warning: The page asked "Delete it?" and got OK']);
});

test("a step waits for a text", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  await page.do("press Later");
  expect(await page.read()).not.toContain("It is later now");
  await page.do("wait It is later now");
  expect(await page.read()).toContain("It is later now");
  // Closing the page ends what waits.
  const waiting = reasonOf(page, "wait Never");
  page.close();
  expect(await waiting).toContain("aborted");
  await expect(page.read()).rejects.toThrow("The page was closed");
});

test("a long page comes in parts", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  await page.do("press Long");
  const first = await page.read();
  expect(first).toContain('/ "Limits", part 1 of 3');
  expect(first.length).toBeLessThan(8100);
  expect((await page.read(3)).trimEnd()).toMatch(/Line 1999$/);
});

test("states and names of a page come through", { tags: ["WEB-5"] }, () => {
  const node = (id: number, role: string, name: string, children: number[] = [], properties: object = {}) => ({
    ...{ nodeId: String(id), ignored: role === "", role: { value: role }, name: { value: name } },
    ...{ childIds: children.map(String), backendDOMNodeId: id },
    properties: Object.entries(properties).map(([name, value]) => ({ name, value: { value } })),
  });
  const options = Array.from({ length: 32 }, (_, index) => node(100 + index, "option", `Desk ${index}`));
  const text = describePage([
    node(1, "RootWebArea", "", [2, 3, 5, 8]),
    node(2, "checkbox", "All", [], { checked: "mixed", disabled: true, invalid: "false" }),
    node(3, "tree", "Desks", [4]),
    node(4, "treeitem", "Asia", [], { expanded: true, selected: true }),
    node(5, "", "", [6, 7]),
    node(6, "heading", "", [9], { level: 3 }),
    node(9, "StaticText", "More"),
    node(7, "image", ""),
    node(8, "combobox", "Desk", options.map(({ nodeId }) => Number(nodeId))),
    ...options,
  ]);
  const [checkbox, tree, asia, heading, desk, ...rest] = text.split("\n");
  expect(checkbox).toBe('[2] checkbox "All" (partly checked, disabled)');
  expect([tree, asia, heading]).toEqual(['tree "Desks":', '  [4] treeitem "Asia" (selected, expanded)', "### More"]);
  expect(desk).toMatch(/^\[8\] combobox "Desk" of "Desk 0", .*"Desk 29", 2 more$/);
  expect(rest).toEqual([]);
  expect(describePage([])).toBe("");
});

test("what an expert presses is marked while the user looks on", { tags: ["WEB-6"] }, async () => {
  const sent: string[] = [];
  const openShown: OpenView = async (address) => {
    const view = await openView(address);
    const send = <T>(method: string, params?: object) => {
      sent.push(method);
      return view.send<T>(method, params);
    };
    return { ...view, isShown: true, send };
  };
  const page = await WebPage.open(openShown, { only: await serveWebApp() }, "/");
  onTestFinished(() => page.close());
  const said: unknown[] = [];
  await page.do(`press ${await numberOf(page, "Delete")}`, (step) => void said.push(step));
  await page.do(`type ${await numberOf(page, "Note")} new note`, (step) => void said.push(step));
  await page.do(`type ${await numberOf(page, "Note")}`, (step) => void said.push(step));
  await page.do("press Find", (step) => void said.push(step));
  expect(said).toEqual([
    { kind: "press", on: "Delete" },
    { kind: "type", on: "new note" },
    { kind: "type", on: "" },
    { kind: "press", on: "Find" },
  ]);
  const steps = ["Overlay.highlightNode", "Overlay.hideHighlight", "Input.dispatchMouseEvent"];
  const order = sent.filter((method) => steps.includes(method));
  expect(order.slice(0, 3)).toEqual(steps);
  expect(order.filter((method) => method === "Overlay.highlightNode")).toHaveLength(4);
});

test("a page can only be as wide as a screen", { tags: ["WEB-5"] }, async () => {
  const page = await openPage();
  await page.do("width 390");
  expect(await reasonOf(page, "width 90")).toContain("A page can be 240 to 3000 wide");
  expect(await reasonOf(page, "width wide")).toContain("A page can be 240 to 3000 wide");
  expect(page.width).toBe(390);
});
