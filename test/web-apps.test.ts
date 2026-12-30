import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { Browsers } from "../server/browsers.ts";
import { removeFolder } from "../server/files.ts";
import { programFolders } from "../server/sandbox.ts";
import { LatestPictures } from "../server/trials.ts";
import type { OpenView } from "../server/webPage.ts";
import type { BrowserView } from "../shared/chat.ts";
import { openView, pressAsUser } from "./view.ts";
import { copyWebApp } from "./web-app/start.ts";

/**
 * Starts the web app of the tests in the conversation "one". `seen` is what the user sees, newest last.
 * `expert.isAtWork` says whether a reply is in progress.
 */
async function startWebApp({ path = "/", signal = new AbortController().signal, open = openView as OpenView } = {}) {
  const home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  onTestFinished(() => removeFolder(home));
  const seen: (BrowserView | null)[] = [];
  const expert = { isAtWork: true };
  const apps = new Browsers({
    openView: open,
    own: () => "http://localhost:5990",
    onChange: (_chat, browser) => void seen.push(browser),
    isAtWork: () => expert.isAtWork,
  });
  onTestFinished(() => apps.stop());
  /** Nobody is asked about a web app. */
  const confirm = () => Promise.reject(new Error("There was a question"));
  const use = (steps: string[], signal?: AbortSignal) => apps.use("one", { steps, signal, confirm });
  /** The tab of the web app, as the user sees it now */
  const tab = () => seen.at(-1)!.tabs[0]!;
  const start = async (command = "node server.mjs $PORT") => {
    const visible = { hidden: [homedir()], open: programFolders() };
    const directory = copyWebApp(join(home, "app"));
    const look = await apps.start("one", { name: "limits", command, path, directory, visible, confirm: async () => true, signal });
    return { text: look!.text, address: `http://localhost:${/Ready on (\d+)/.exec(look!.text)![1]}` };
  };
  return { apps, use, tab, start, seen, expert, ...(await start()) };
}

const isThere = (address: string) => fetch(address).then(() => true, () => false);

test("steps are taken until one fails", { tags: ["WEB-5"] }, async () => {
  const { use } = await startWebApp();
  const { text } = await use(["press Plain", "press Nowhere", "press Delete"]);
  expect(text).toMatch(/^Failed at "press Nowhere": Nothing on the page says "Nowhere"\. The steps after it were not taken\n\n\/ "Limits"/);
  expect(text).toContain("plain pressed");
  // What the page and the server say comes only once.
  const again = await use(["press Delete"]);
  expect(again.text).toContain("The page said:\nwarning: The page asked");
  expect(again.text).not.toContain("The server said");
  expect((await use([])).text).not.toContain("The page said");
});

test("only the latest pictures are kept", { tags: ["WEB-13"] }, () => {
  const pictures = new LatestPictures();
  for (let number = 1; number <= 41; number++) expect(pictures.add(Buffer.from(`${number}`))).toBe(number);
  expect([1, 2, 41, 42].map((number) => pictures.get(number)?.png.toString())).toEqual([undefined, "2", "41", undefined]);
});

test("the pictures of the page have numbers", { tags: ["WEB-13"] }, async () => {
  let picture = async () => Buffer.from("now");
  const { apps, use } = await startWebApp({ open: async (reach) => ({ ...(await openView(reach)), picture: () => picture() }) });
  expect((await use([])).text).toMatch(/This was picture 2\.$/);
  expect(apps.pictureOf("one", 2)?.png.toString()).toBe("now");
  // The system can refuse one, which is no reason to end the work.
  picture = () => Promise.reject(new Error("No picture"));
  expect((await use(["press Plain"])).text).toMatch(/plain pressed(?!.*picture)/s);
});

test("there is one server for each conversation, which ends with it", { tags: ["WEB-3"] }, async () => {
  const { apps, use, start, address } = await startWebApp();
  const second = await start();
  expect([await isThere(address), await isThere(second.address)]).toEqual([false, true]);
  await expect(apps.use("two", { steps: [], confirm: async () => true })).rejects.toThrow("Nothing is open");
  // Closing it breaks off what is in progress.
  const waiting = use(["wait Never"]).catch(({ message }: Error) => message);
  await apps.close("one");
  expect(await waiting).toContain("closed");
  expect(await isThere(second.address)).toBe(false);
});

test("a server ends some time after its last use", { tags: ["WEB-3"] }, async () => {
  const later = vi.spyOn(globalThis, "setTimeout");
  const { use, address } = await startWebApp();
  const [end] = later.mock.calls.findLast(([, ms]) => ms === 15 * 60_000)!;
  later.mockRestore();
  end();
  await expect.poll(() => isThere(address)).toBe(false);
  await expect(use([])).rejects.toThrow("Call start_web_app again");
});

test("an expert learns that the server has ended", { tags: ["WEB-1"] }, async () => {
  const { use, address } = await startWebApp();
  await isThere(`${address}/ends`);
  // On Windows, the shell that has started it ends a moment later.
  const said: string[] = [];
  const look = async () => {
    said.push(await use([]).then(({ text }) => text, ({ message }: Error) => message));
    return said.at(-1);
  };
  await expect.poll(look).toMatch(/^The server is stopped\. It has ended with exit code 3/);
  expect(said.join("\n")).toContain("Good bye");
  await expect(use([])).rejects.toThrow("Call start_web_app again");
});

test("a page that doesn't open ends the server, too", { tags: ["WEB-1", "WEB-3"] }, async () => {
  const later = vi.spyOn(process, "kill");
  await expect(startWebApp({ path: "https://example.com/" })).rejects.toThrow("not part of the web app");
  expect(process.platform === "win32" || later.mock.calls.length > 0).toBe(true);
});

test("whoever uses the page while the expert is at work takes it over", { tags: ["WEB-7"] }, async () => {
  const { apps, use, tab, seen } = await startWebApp();
  // The second step has to wait until the user gives the page back.
  const using = use(["wait plain pressed", "press Delete"]);
  await expect.poll(() => seen.at(-1)).toMatchObject({ step: { kind: "wait", on: "plain pressed" }, taken: false });
  await pressAsUser(tab().page!, "Plain text");
  await expect.poll(() => seen.at(-1)!.taken).toBe(true);
  await apps.wish("one", { do: "give" });
  const { text } = await using;
  expect(text).toMatch(/^The user has used the page\. The steps from "press Delete" on were not taken\n\n\/ "Limits"/);
  expect(text).toContain("plain pressed");
  expect(seen.at(-1)).toMatchObject({ step: null, taken: false });
  // It is told once.
  expect((await use(["press Delete"])).text).toMatch(/^\/ "Limits"/);
});

test("the page is free when the reply ends", { tags: ["WEB-7"] }, async () => {
  const { apps, use, tab, seen, expert } = await startWebApp();
  await apps.wish("one", { do: "take", tab: tab().id });
  expect(seen.at(-1)!.taken).toBe(true);
  // A stopped reply waits for nobody.
  const stop = new AbortController();
  const waiting = use(["press Delete"], stop.signal).catch(({ message }: Error) => message);
  stop.abort(new Error("Stopped"));
  expect(await waiting).toBe("Stopped");
  expert.isAtWork = false;
  apps.rest("one");
  expect(seen.at(-1)!.taken).toBe(false);
  // Without a reply nobody has to wait, but the expert learns of it.
  await pressAsUser(tab().page!, "Plain text");
  expect(seen.at(-1)!.taken).toBe(false);
  expect((await use(["press Delete"])).text).toMatch(/^The user has used the page\. None of the steps was taken/);
});

test("the user goes through the pages of the web app", { tags: ["WEB-6"] }, async () => {
  const { apps, use, tab: at, seen, address, expert } = await startWebApp();
  expert.isAtWork = false;
  const [start, orders] = [`${address}/`, `${address}/orders`];
  const tab = at().id;
  expect(at()).toMatchObject({ webApp: "limits", server: address, url: start, canGoBack: false, canGoForward: false, width: null });
  await apps.wish("one", { do: "open", tab, address: "/orders" });
  await expect.poll(at).toMatchObject({ url: orders, canGoBack: true, canGoForward: false });
  await apps.wish("one", { do: "back", tab });
  await expect.poll(at).toMatchObject({ url: start, canGoBack: false, canGoForward: true });
  await apps.wish("one", { do: "forward", tab });
  await expect.poll(at).toMatchObject({ url: orders, canGoBack: true });
  expect(seen.at(-1)!.tabs).toHaveLength(1);
  await apps.wish("one", { do: "width", tab, width: 390 });
  expect(at().width).toBe(390);
  // The expert first looks at what the user has left.
  await use(["width full"]);
  expect(at().width).toBe(390);
  await use(["width full"]);
  expect(at().width).toBeNull();
  await use(["press Plain text"]);
  await apps.wish("one", { do: "reload", tab });
  await expect.poll(async () => (await use([])).text).not.toContain("plain pressed");
});

test("the user stops the server and starts it again", { tags: ["WEB-3", "WEB-8"] }, async () => {
  const { apps, use, tab: at, seen, address } = await startWebApp({ path: "/orders" });
  const tab = at().id;
  await apps.wish("one", { do: "stop", tab });
  expect(await isThere(address)).toBe(false);
  expect(at()).toMatchObject({ id: tab, webApp: "limits", page: null, server: null });
  expect(apps.logOf("one")).toContain("Ready on");
  await expect(apps.wish("one", { do: "reload", tab })).rejects.toThrow("This tab is closed");
  await expect(use(["press Find"])).rejects.toThrow("The user has stopped the web app");
  await expect(use([])).rejects.toThrow("Call start_web_app again");
  await apps.wish("one", { do: "start", tab });
  expect(seen.at(-1)).toMatchObject({ tabs: [{ url: `${at().server}/orders` }], step: null });
  expect(await isThere(at().server!)).toBe(true);
  expect((await use([])).text).toMatch(/^The user has used the page/);
});

test("a server that doesn't start again says why", { tags: ["WEB-8"] }, async () => {
  const { apps, tab: at, start, seen } = await startWebApp();
  const tab = at().id;
  await apps.wish("one", { do: "stop", tab });
  await expect(start("echo No such port && exit 4")).rejects.toThrow("exit code 4");
  await expect(apps.wish("one", { do: "start", tab })).rejects.toThrow("The web app didn't start");
  expect(seen.at(-1)).toMatchObject({ tabs: [{ page: null }], step: null });
  expect(apps.logOf("one")).toContain("No such port");
  await apps.wish("one", { do: "close", tab });
  expect(seen.at(-1)).toBeNull();
  await expect(apps.wish("one", { do: "start", tab })).rejects.toThrow("This tab is closed");
});
