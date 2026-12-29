import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { removeFolder } from "../server/files.ts";
import { programFolders } from "../server/sandbox.ts";
import { WebApps } from "../server/webApps.ts";
import type { WebAppView } from "../shared/chat.ts";
import { openView, pressAsUser } from "./view.ts";
import { copyWebApp } from "./web-app/start.ts";

/**
 * Starts the web app of the tests in the conversation "one". `seen` is what the user sees, newest last.
 * `expert.isAtWork` says whether a reply is in progress.
 */
async function startWebApp({ path = "/", signal = new AbortController().signal } = {}) {
  const home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  onTestFinished(() => removeFolder(home));
  const seen: WebAppView[] = [];
  const expert = { isAtWork: true };
  const apps = new WebApps({
    openView,
    onChange: (_chat, webApp) => void seen.push(webApp),
    isAtWork: () => expert.isAtWork,
  });
  onTestFinished(() => apps.stop());
  const start = async (command = "node server.mjs $PORT") => {
    const visible = { hidden: [homedir()], open: programFolders() };
    const directory = copyWebApp(join(home, "app"));
    const look = await apps.start("one", { name: "limits", command, path, directory, visible, confirm: async () => true, signal });
    return { text: look!.text, address: `http://localhost:${/Ready on (\d+)/.exec(look!.text)![1]}` };
  };
  return { apps, start, seen, expert, ...(await start()) };
}

const isThere = (address: string) => fetch(address).then(() => true, () => false);

test("steps are taken until one fails", { tags: ["WEB-5"] }, async () => {
  const { apps } = await startWebApp();
  const { text } = await apps.use("one", { steps: ["press Plain", "press Nowhere", "press Delete"] });
  expect(text).toMatch(/^Failed at "press Nowhere": Nothing on the page says "Nowhere"\. The steps after it were not taken\n\n\/ "Limits"/);
  expect(text).toContain("plain pressed");
  // What the page and the server say comes only once.
  const again = await apps.use("one", { steps: ["press Delete"] });
  expect(again.text).toContain("The page said:\nwarning: The page asked");
  expect(again.text).not.toContain("The server said");
  expect((await apps.use("one", { steps: [] })).text).not.toContain("The page said");
});

test("there is one server for each conversation, which ends with it", { tags: ["WEB-3"] }, async () => {
  const { apps, start, address } = await startWebApp();
  const second = await start();
  expect([await isThere(address), await isThere(second.address)]).toEqual([false, true]);
  await expect(apps.use("two", { steps: [] })).rejects.toThrow("No web app is open");
  // Closing it breaks off what is in progress.
  const waiting = apps.use("one", { steps: ["wait Never"] }).catch(({ message }: Error) => message);
  await apps.close("one");
  expect(await waiting).toContain("closed");
  expect(await isThere(second.address)).toBe(false);
});

test("a server ends some time after its last use", { tags: ["WEB-3"] }, async () => {
  const later = vi.spyOn(globalThis, "setTimeout");
  const { apps, address } = await startWebApp();
  const [end] = later.mock.calls.findLast(([, ms]) => ms === 15 * 60_000)!;
  later.mockRestore();
  end();
  await expect.poll(() => isThere(address)).toBe(false);
  await expect(apps.use("one", { steps: [] })).rejects.toThrow("Call start_web_app first");
});

test("an expert learns that the server has ended", { tags: ["WEB-1"] }, async () => {
  const { apps, address } = await startWebApp();
  await isThere(`${address}/ends`);
  // On Windows, the shell that has started it ends a moment later.
  const said: string[] = [];
  const look = async () => {
    said.push(await apps.use("one", { steps: [] }).then(({ text }) => text, ({ message }: Error) => message));
    return said.at(-1);
  };
  await expect.poll(look).toMatch(/^The server is stopped\. It has ended with exit code 3/);
  expect(said.join("\n")).toContain("Good bye");
  await expect(apps.use("one", { steps: [] })).rejects.toThrow("No web app is open");
});

test("a page that doesn't open ends the server, too", { tags: ["WEB-1", "WEB-3"] }, async () => {
  const later = vi.spyOn(process, "kill");
  await expect(startWebApp({ path: "https://example.com/" })).rejects.toThrow("Only pages of this web app");
  expect(process.platform === "win32" || later.mock.calls.length > 0).toBe(true);
});

test("whoever uses the page while the expert is at work takes it over", { tags: ["WEB-7"] }, async () => {
  const { apps, seen } = await startWebApp();
  const { page } = seen.at(-1)!;
  // The second step has to wait until the user gives the page back.
  const using = apps.use("one", { steps: ["wait plain pressed", "press Delete"] });
  await expect.poll(() => seen.at(-1)).toMatchObject({ step: { kind: "wait", on: "plain pressed" }, taken: false });
  await pressAsUser(page!, "Plain text");
  await expect.poll(() => seen.at(-1)!.taken).toBe(true);
  await apps.wish("one", { do: "give" });
  const { text } = await using;
  expect(text).toMatch(/^The user has used the page\. The steps from "press Delete" on were not taken\n\n\/ "Limits"/);
  expect(text).toContain("plain pressed");
  expect(seen.at(-1)).toMatchObject({ step: null, taken: false });
  // It is told once.
  expect((await apps.use("one", { steps: ["press Delete"] })).text).toMatch(/^\/ "Limits"/);
});

test("the page is free when the reply ends", { tags: ["WEB-7"] }, async () => {
  const { apps, seen, expert } = await startWebApp();
  await apps.wish("one", { do: "take" });
  expect(seen.at(-1)!.taken).toBe(true);
  // A stopped reply waits for nobody.
  const stop = new AbortController();
  const waiting = apps.use("one", { steps: ["press Delete"], signal: stop.signal }).catch(({ message }: Error) => message);
  stop.abort(new Error("Stopped"));
  expect(await waiting).toBe("Stopped");
  expert.isAtWork = false;
  apps.rest("one");
  expect(seen.at(-1)!.taken).toBe(false);
  // Without a reply nobody has to wait, but the expert learns of it.
  await pressAsUser(seen.at(-1)!.page!, "Plain text");
  expect(seen.at(-1)!.taken).toBe(false);
  expect((await apps.use("one", { steps: ["press Delete"] })).text).toMatch(/^The user has used the page\. None of the steps was taken/);
});

test("the user goes through the pages of the web app", { tags: ["WEB-6"] }, async () => {
  const { apps, seen, address, expert } = await startWebApp();
  expert.isAtWork = false;
  const at = () => seen.at(-1);
  expect(at()).toMatchObject({ name: "limits", address, path: "/", canGoBack: false, canGoForward: false, width: null });
  await apps.wish("one", { do: "open", path: "/orders" });
  await expect.poll(at).toMatchObject({ path: "/orders", canGoBack: true, canGoForward: false });
  await apps.wish("one", { do: "back" });
  await expect.poll(at).toMatchObject({ path: "/", canGoBack: false, canGoForward: true });
  await apps.wish("one", { do: "forward" });
  await expect.poll(at).toMatchObject({ path: "/orders", canGoBack: true });
  await expect(apps.wish("one", { do: "open", path: "https://example.com/" })).rejects.toThrow("Only pages of this web app");
  await apps.wish("one", { do: "width", width: 390 });
  expect(at()!.width).toBe(390);
  // The expert first looks at what the user has left.
  await apps.use("one", { steps: ["width full"] });
  expect(at()!.width).toBe(390);
  await apps.use("one", { steps: ["width full"] });
  expect(at()!.width).toBeNull();
  await apps.use("one", { steps: ["press Plain text"] });
  await apps.wish("one", { do: "reload" });
  await expect.poll(async () => (await apps.use("one", { steps: [] })).text).not.toContain("plain pressed");
});

test("the user stops the server and starts it again", { tags: ["WEB-3", "WEB-8"] }, async () => {
  const { apps, seen, address } = await startWebApp({ path: "/orders" });
  await apps.wish("one", { do: "stop" });
  expect(await isThere(address)).toBe(false);
  expect(seen.at(-1)).toMatchObject({ name: "limits", page: null });
  expect(apps.logOf("one")).toContain("Ready on");
  await expect(apps.wish("one", { do: "reload" })).rejects.toThrow("The web app has ended");
  await expect(apps.use("one", { steps: ["press Find"] })).rejects.toThrow("The user has stopped the web app");
  await expect(apps.use("one", { steps: [] })).rejects.toThrow("Call start_web_app first");
  await apps.wish("one", { do: "start" });
  expect(seen.at(-1)).toMatchObject({ path: "/orders", step: null });
  expect(await isThere(seen.at(-1)!.address)).toBe(true);
  expect((await apps.use("one", { steps: [] })).text).toMatch(/^The user has used the page/);
});

test("a server that doesn't start again says why", { tags: ["WEB-8"] }, async () => {
  const { apps, start, seen } = await startWebApp();
  await apps.wish("one", { do: "stop" });
  await expect(start("echo No such port && exit 4")).rejects.toThrow("exit code 4");
  await expect(apps.wish("one", { do: "start" })).rejects.toThrow("The web app didn't start");
  expect(seen.at(-1)).toMatchObject({ page: null, step: null });
  expect(apps.logOf("one")).toContain("No such port");
  await expect(apps.wish("two", { do: "start" })).rejects.toThrow("The web app has ended");
});
