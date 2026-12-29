import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { removeFolder } from "../server/files.ts";
import { programFolders } from "../server/sandbox.ts";
import { WebApps } from "../server/webApps.ts";
import { openView } from "./view.ts";
import { copyWebApp } from "./web-app/start.ts";

/** Starts the web app of the tests in the conversation "one". */
async function startWebApp({ path = "/", signal = new AbortController().signal } = {}) {
  const home = mkdtempSync(join(tmpdir(), "tsukibito-"));
  onTestFinished(() => removeFolder(home));
  const apps = new WebApps(openView);
  onTestFinished(() => apps.stop());
  const start = async (command = "node server.mjs $PORT") => {
    const visible = { hidden: [homedir()], open: programFolders() };
    const directory = copyWebApp(join(home, "app"));
    const look = await apps.start("one", { command, path, directory, visible, confirm: async () => true, signal });
    return { text: look!.text, address: `http://localhost:${/Ready on (\d+)/.exec(look!.text)![1]}` };
  };
  return { apps, start, ...(await start()) };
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
