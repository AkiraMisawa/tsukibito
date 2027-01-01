import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { type AddressInfo, createServer as createSocket } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { promisify } from "node:util";
import electronPath, { type WebContentsView } from "electron";
import type { ElectronApplication, Locator, Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, inject, onTestFinished, test, vi } from "vitest";
import { writeEntries } from "../desktop/entries.ts";
import { useShellPath } from "../desktop/environment.ts";
import { removeFolder } from "../server/files.ts";
import { SPEECH_MODEL } from "../server/speechModel.ts";
import { locales } from "../shared/locales/index.ts";
import { copySource, iconMenu, launch, sourceArgs } from "./electron.ts";
import { dragFiles } from "./dragging.ts";
import type { Call } from "./fake-azure.ts";
import { addGivenFolder, write } from "./folders.ts";
import { azure, freePort, home, restartWith } from "./harness.ts";
import { pagesIn } from "./office.ts";
import { PATIENCE_MS } from "./patience.ts";
import { QUICK_BACKEND, recording, voice } from "./speech.ts";
import { reportTemplate } from "./templates.ts";
import { startForge } from "./web-app/start.ts";
import { startSite } from "./web-site.ts";

const WINDOWS = process.platform === "win32";
const LINUX = process.platform === "linux";

const source = mkdtempSync(join(tmpdir(), "tsukibito-desktop-"));
beforeAll(() => copySource(source, inject("webRoot")));
afterAll(() => removeFolder(source));

const opened: ElectronApplication[] = [];
// Runs before the harness deletes the data.
afterEach(async () => {
  for (const electron of opened.splice(0)) await electron.close().catch(() => {});
});

/** Starts the desktop app with data of its own, next to the app of the harness. */
async function openDesktop(settings: object = {}, options: Parameters<typeof launch>[1] = {}) {
  const port = await freePort();
  const models = [{ id: "gpt-5" }];
  write("desktop/config.json", JSON.stringify({ port, language: "en", azure: { baseUrl: azure.url, models }, ...settings }));
  const electron = await launch(join(home, "desktop"), options);
  opened.push(electron);
  const ended = once(electron.process(), "exit").then(([code]) => code as number);
  const window = await electron.firstWindow();
  await window.getByRole("textbox", { name: "Message" }).waitFor({ state: "attached" });
  return { electron, window, port, ended };
}

const isVisible = (electron: ElectronApplication) =>
  electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible());
const closeWindow = (electron: ElectronApplication) =>
  electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());

/** Runs the desktop app until it ends by itself, and returns what it wrote. */
async function runDesktop(folder: string, probe?: string) {
  const env = { ...process.env, TSUKIBITO_HOME: join(home, folder) };
  const child = spawn(electronPath as unknown as string, sourceArgs(probe), { env });
  const [output, [code]] = await Promise.all([child.stdout.toArray(), once(child, "exit")]);
  return { code, output: Buffer.concat(output).toString() };
}

test("goes on without its window", { tags: ["APP-2", "APP-7"] }, async () => {
  const { electron, window, port, ended } = await openDesktop();
  await expect.poll(() => isVisible(electron)).toBe(true);
  await closeWindow(electron);
  expect(await isVisible(electron)).toBe(false);
  expect((await fetch(`http://127.0.0.1:${port}`)).ok).toBe(true);

  // What a click on a notification does. See web/useNotifications.ts
  await window.evaluate(() => globalThis.window.desktop!.show());
  await expect.poll(() => isVisible(electron)).toBe(true);

  await closeWindow(electron);
  expect(await iconMenu(electron, "Open tsukibito")).toEqual(["Open tsukibito", "Quit"]);
  await expect.poll(() => isVisible(electron)).toBe(true);

  await iconMenu(electron, "Quit");
  expect(await ended).toBe(0);
});

test("the menu of the icon changes its language with the app", { tags: ["APP-2"] }, async () => {
  const { electron } = await openDesktop();
  expect(await iconMenu(electron)).toEqual(["Open tsukibito", "Quit"]);
  const path = join(home, "desktop", "config.json");
  writeFileSync(path, readFileSync(path, "utf8").replace('"language":"en"', '"language":"ja"'));
  const { open, quit } = locales.ja.desktop;
  await expect.poll(() => iconMenu(electron)).toEqual([open, quit]);
});

test("runs only once", { tags: ["APP-7"] }, async () => {
  const { electron } = await openDesktop();
  await expect.poll(() => isVisible(electron)).toBe(true);
  await closeWindow(electron);
  expect(await runDesktop("desktop")).toMatchObject({ code: 0 });
  await expect.poll(() => isVisible(electron)).toBe(true);
});

test("ends without a question, and goes on with a reply at the next start", { tags: ["APP-2", "REQ-7"] }, async () => {
  await restartWith({ words: Array(200).fill("a"), delayMs: 100 });
  const { electron, window, ended } = await openDesktop();
  const message = window.getByRole("textbox", { name: "Message" });
  await message.fill("A long story");
  await window.getByRole("button", { name: "Send", disabled: false }).waitFor();
  await message.press("Enter");
  await window.locator(".message.assistant").getByText("a").waitFor();
  await iconMenu(electron, "Quit");
  expect(await ended).toBe(0);

  await restartWith({ words: ["The end"] });
  await openDesktop();
  await expect.poll(() => JSON.stringify(azure.requests)).toContain("A long story");
});

test("keeps the computer awake during work, unless the settings say no", { tags: ["APP-10"] }, async () => {
  const written = Promise.withResolvers<void>();
  await restartWith({ words: ["The end"], until: written.promise });
  const { electron, window } = await openDesktop({ keepAwake: true });
  await electron.evaluate(({ powerSaveBlocker }) => {
    const start = powerSaveBlocker.start.bind(powerSaveBlocker);
    powerSaveBlocker.start = (type) => Object.assign(globalThis, { awake: { type, id: start(type) } }).awake.id;
  });
  /** What keeps the computer awake now */
  const awake = () =>
    electron.evaluate(({ powerSaveBlocker }) => {
      const { type, id } = (globalThis as { awake?: { type: string; id: number } }).awake ?? {};
      return id !== undefined && powerSaveBlocker.isStarted(id) ? type : null;
    });
  const message = window.getByRole("textbox", { name: "Message" });
  await message.fill("A long story");
  await window.getByRole("button", { name: "Send", disabled: false }).waitFor();
  await message.press("Enter");
  await expect.poll(awake).toBe("prevent-app-suspension");

  const path = join(home, "desktop", "config.json");
  const settings = readFileSync(path, "utf8");
  writeFileSync(path, settings.replace('"keepAwake":true', '"keepAwake":false'));
  await expect.poll(awake).toBeNull();
  writeFileSync(path, settings);
  await expect.poll(awake).toBe("prevent-app-suspension");
  written.resolve();
  await window.locator(".message.assistant").getByText("The end").waitFor();
  await expect.poll(awake).toBeNull();
});

test("ends at once when the computer shuts down", { tags: ["APP-2"] }, async () => {
  const { electron, ended } = await openDesktop();
  await electron.evaluate(({ app, powerMonitor }) => {
    powerMonitor.emit("shutdown");
    setTimeout(() => app.quit());
  });
  expect(await ended).toBe(0);
});

const PRINT_ERRORS = `require("electron").dialog.showErrorBox = (...texts) => console.log(JSON.stringify(texts));`;

test("shows why it could not start", { tags: ["APP-6"] }, async () => {
  const probe = write("probe.cjs", PRINT_ERRORS);
  const start = async (settings: string) => {
    write("broken/config.json", settings);
    const { code, output } = await runDesktop("broken", probe);
    expect(code).toBe(0);
    return output;
  };
  expect(await start("{")).toContain(`["tsukibito","The settings are not valid.`);

  const other = createSocket().listen(0, "127.0.0.1");
  await once(other, "listening");
  expect(await start(JSON.stringify({ port: (other.address() as AddressInfo).port }))).toContain("EADDRINUSE");
  other.close();
});

test("ends without an error while it is still opening", { tags: ["APP-2"] }, async () => {
  const quit = `require("electron").app.on("web-contents-created", (_, page) =>
    page.once("did-start-loading", () => require("electron").app.quit()));`;
  const probe = write("probe.cjs", PRINT_ERRORS + quit);
  write("early/config.json", JSON.stringify({ port: await freePort() }));
  const { code, output } = await runDesktop("early", probe);
  expect(code).toBe(0);
  expect(output).not.toContain("tsukibito");
});

test("trusts the certificates that are installed on the computer", { tags: ["CONF-23"] }, async () => {
  const probe = write(
    "probe.cjs",
    `const tls = require("node:tls");
     const { getCACertificates } = tls;
     const [known, other] = getCACertificates("bundled");
     tls.setDefaultCACertificates([known]);
     tls.getCACertificates = (type) => (type === "system" ? [other] : getCACertificates(type));`,
  );
  const { electron } = await openDesktop({}, { probe });
  const trusted = await electron.evaluate(() =>
    process.getBuiltinModule("node:tls").getCACertificates("default"),
  );
  expect(trusted).toHaveLength(2);
});

test("starts at login without its window", { tags: ["APP-3"] }, async () => {
  // Keeps what the app would change on this computer.
  const probe = write(
    "probe.cjs",
    `const { app, shell } = require("electron");
     app.setLoginItemSettings = (settings) => (globalThis.login = settings);
     shell.writeShortcutLink = () => {};`,
  );
  const entry = join(home, "settings/autostart/tsukibito.desktop");
  const open = async (startAtLogin: boolean, args: string[]) => {
    const linux = { XDG_CONFIG_HOME: join(home, "settings"), XDG_DATA_HOME: join(home, "data") };
    const env = { ELECTRON_FORCE_IS_PACKAGED: "true", ...linux };
    const { electron, ended } = await openDesktop({ startAtLogin }, { env, probe, args });
    const login = await electron.evaluate(() => (globalThis as unknown as { login: object }).login);
    return { electron, ended, login: LINUX ? existsSync(entry) && readFileSync(entry, "utf8") : login };
  };
  const first = await open(true, ["--hidden"]);
  const arranged = { openAtLogin: true, args: ["--hidden"] };
  expect(first.login).toEqual(LINUX ? expect.stringMatching(/^Exec=".+" --hidden$/m) : arranged);
  expect(await isVisible(first.electron)).toBe(false);
  await iconMenu(first.electron, "Open tsukibito");
  await expect.poll(() => isVisible(first.electron)).toBe(true);
  await iconMenu(first.electron, "Quit");
  await first.ended;

  const { login } = await open(false, []);
  if (LINUX) expect(login).toBe(false);
  else expect(login).toMatchObject({ openAtLogin: false });
});

test.skipIf(WINDOWS)("is in the list of apps on Linux, where it can also be ended", { tags: ["APP-1", "APP-2"] }, () => {
  // Every character that has a meaning in these files
  const program = '/home/a b/100%/$x/`"\\/tsukibito';
  const [data, config] = [join(home, "data"), join(home, "config")];
  writeEntries({ program, data, config, openAtLogin: true });
  const quoted = '"/home/a b/100%%/\\\\$x/\\\\`\\\\"\\\\\\\\/tsukibito"';
  const entry = readFileSync(join(data, "applications/tsukibito.desktop"), "utf8");
  const [app, quit] = entry.split("\n[Desktop Action quit]\n");
  expect(app).toContain(`\nExec=${quoted}\n`);
  expect(app).toContain('\nTryExec=/home/a b/100%/$x/`"\\\\/tsukibito\n');
  expect(app).toContain('\nIcon=/home/a b/100%/$x/`"\\\\/tsukibito.png\n');
  const { quit: name } = locales.ja.desktop;
  expect(quit).toBe(`Name=Quit\nName[en]=Quit\nName[ja]=${name}\nExec=${quoted} --quit\n`);
  expect(readFileSync(join(config, "autostart/tsukibito.desktop"), "utf8")).toContain(`\nExec=${quoted} --hidden\n`);
});

test("uses the shared experts and the source of models that the build names", { tags: ["SHARE-11", "VOICE-4"] }, async () => {
  const about = join(source, "package.json");
  const text = readFileSync(about, "utf8");
  onTestFinished(() => writeFileSync(about, text));
  const experts = join(home, "remote");
  const models = "https://models.example.com";
  writeFileSync(about, JSON.stringify({ ...JSON.parse(text), experts, models }));
  const { port } = await openDesktop();
  const settings = await (await fetch(`http://127.0.0.1:${port}/api/settings`)).json();
  expect(settings).toMatchObject({ defaultSharedRepository: experts, defaultModelSource: models });
});

test("records, and starts the library that makes text of it", { tags: ["VOICE-3", "VOICE-12"] }, async () => {
  const model = "not really a model";
  write(`models/${SPEECH_MODEL.file}`, model);
  const microphone = write("microphone.wav", recording(voice));
  // On a Mac, the pretended microphone can't read the file from its sandbox, and hears nothing.
  const pretend = ["--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${microphone}`, "--no-sandbox"];
  const settings = { voice: { modelSource: join(home, "models") } };
  const env = { TRANSCRIBE_BACKENDS: QUICK_BACKEND };
  const { electron, window } = await openDesktop(settings, { args: pretend, env });
  // Names the step that takes too long.
  window.setDefaultTimeout(PATIENCE_MS);
  const sha256 = createHash("sha256").update(model).digest("hex");
  await electron.evaluate(({ app, systemPreferences }, expected) => {
    const { createRequire } = process.getBuiltinModule("node:module");
    const { SPEECH_MODEL } = createRequire(`${app.getAppPath()}/`)("./server/speechModel.ts");
    Object.assign(SPEECH_MODEL, expected);
    // Nobody is there to answer the question of macOS.
    const answers = [false, true];
    systemPreferences.askForMediaAccess = async () => answers.shift()!;
  }, { size: model.length, sha256 });

  const press = (name: string) => window.getByRole("button", { name, exact: true }).click();
  await press("Speak");
  await press("Switch on");
  await window.getByText("Voice input is ready.").waitFor();
  if (process.platform === "darwin") {
    await press("Speak");
    await window.getByText("The app may not use the microphone.").waitFor();
  }
  await press("Speak");
  await window.locator("time", { hasText: "0:01" }).waitFor();
  await press("Make text");
  await window.getByRole("alert").filter({ hasText: "loading model" }).waitFor();
});

test("opens links in the usual browser", { tags: ["APP-8"] }, async () => {
  const { electron, window, port } = await openDesktop();
  await electron.evaluate(({ shell }) => {
    const opened: string[] = [];
    shell.openExternal = async (url) => void opened.push(url);
    Object.assign(globalThis, { opened });
  });
  const opened = () => electron.evaluate(() => (globalThis as unknown as { opened: string[] }).opened);
  await window.evaluate(() => {
    for (const url of ["https://example.com/a", "file:///etc/hosts"]) globalThis.window.open(url);
    location.href = "https://example.com/b";
  });
  await expect.poll(opened).toEqual(["https://example.com/a", "https://example.com/b"]);
  expect(electron.windows()).toHaveLength(1);
  expect(window.url()).toContain(`http://localhost:${port}/`);
});

/** Writes to the expert "dev", and lets it have its repository. Returns what its model has read after these calls. */
async function askExpert(window: Page, calls: Call[]): Promise<string> {
  window.setDefaultTimeout(PATIENCE_MS);
  await window.evaluate(async () => {
    const headers = { "content-type": "application/json" };
    const body = JSON.stringify({ expert: "dev", model: "azure/gpt-5" });
    const { id } = await (await fetch("/api/chats", { method: "POST", headers, body })).json();
    location.hash = id;
  });
  await window.getByText("Work about web apps").waitFor();
  const message = window.getByRole("textbox", { name: "Message" });
  await message.fill("Try it");
  await window.getByRole("button", { name: "Send", disabled: false }).click();
  // Where there is no sandbox for the server, the model that judges commands allows it.
  await window.getByRole("button", { name: "Allow", exact: true }).click();
  // Each call has its own time, and the error names the one that takes too long.
  for (const [index, { name }] of calls.entries()) {
    const answered = () => azure.requests.length - 1;
    await expect.poll(answered, { message: `${index + 1}: ${name}`, timeout: PATIENCE_MS }).toBeGreaterThan(index);
  }
  await window.locator(".message.assistant").getByText("Tried").waitFor();
  return JSON.stringify(azure.requests.at(-1)!.body);
}

test("a file that is dropped is used where it is", { tags: ["PROJ-46"] }, async () => {
  const given = addGivenFolder();
  const table = given("boxes.csv", "Shelf,Boxes\nWest,4");
  const [folder, notes] = [dirname(table), given("notes.md", "# Shelves")];
  write("desktop/projects/stock/PROJECT.md", "---\nname: Move the stock\n---\n");
  const { window } = await openDesktop();
  // The screen of a Mac on GitHub is 1024 pixels wide, and sometimes the window is, too. Then the pane is only
  // open for what the address names.
  await window.evaluate(() => (location.hash = "project/stock/files"));
  const pane = window.getByRole("complementary", { name: "Threads, tasks and files" });
  const search = pane.getByRole("searchbox", { name: "Find a file" });
  const zone = (text: string) => pane.locator(".drop-area > div", { hasText: text });
  const drop = async (paths: string[], place: Locator) => {
    const drag = await dragFiles(window, paths);
    await drag.over(search);
    await drag.drop(place);
  };

  // Wherever the user drops it on the tab
  await drop([notes], pane.getByRole("link", { name: "Files", exact: true }));
  await pane.getByText(`Used where it is: ${notes}`).waitFor();
  // A folder is used where it is in any case.
  await drop([table, folder], zone("Put in a copy"));
  await pane.getByText('A copy of "boxes.csv" is in the project now.').waitFor();
  await pane.getByText(`Used where it is: ${folder}`).waitFor();
  const project = () => readFileSync(join(home, "desktop/projects/stock/PROJECT.md"), "utf8");
  expect(project()).toContain(notes);
  expect(project()).toContain(folder);
  await pane.getByRole("button", { name: "Undo" }).click();
  await pane.getByText("Undone.").waitFor();
  expect(project()).toContain(notes);
  expect(project()).not.toContain(`${folder}\n`);
  expect(existsSync(join(home, "desktop/projects/stock/files/boxes.csv"))).toBe(false);

  // The app knows the original of a copy.
  await drop([table], zone("Put in a copy"));
  await pane.getByText('A copy of "boxes.csv" is in the project now.').waitFor();
  given("boxes.csv", "Shelf,Boxes\nWest,5");
  await pane.getByText("The original has changed").waitFor();

  // What comes from a page is nowhere else.
  await search.evaluate((element) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["West 4"], "from-a-page.txt"));
    element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  });
  await pane.getByText('A copy of "from-a-page.txt" is in the project now.').waitFor();
});

test("slides become a PDF with one on each page", { tags: ["PROJ-71", "PROJ-43"] }, async () => {
  const folder = join(home, "shared");
  mkdirSync(folder);
  write("desktop/projects/stock/PROJECT.md", "---\nname: Move the stock\n---\n");
  write("desktop/projects/stock/files/boxes.csv", "Shelf,Boxes\nWest,4\n");
  write("desktop/projects/stock/files/deck.slides", "# Boxes\n\n## By shelf\n![](boxes.csv?bars)\n\n## All\n![](boxes.csv)\n");
  const { window } = await openDesktop({ handOverFolder: folder });
  await window.evaluate(() => (location.hash = "project/stock/files/files%2Fdeck.slides"));
  const pane = window.getByRole("complementary", { name: "Threads, tasks and files" });
  await pane.getByRole("button", { name: "Hand over" }).click();
  // The window for printing would only be in the way here.
  expect(await pane.getByRole("button", { name: /^Print/ }).count()).toBe(0);
  await pane.getByRole("button", { name: "Put deck.pdf into the shared folder" }).click();
  await pane.getByText(`It is in ${join(folder, "deck.pdf")}.`).waitFor();
  expect(pagesIn(readFileSync(join(folder, "deck.pdf")))).toEqual(["0 0 960 540", "0 0 960 540", "0 0 960 540"]);
  // Nothing of the paper stays on the screen.
  expect(await window.locator(".pages").count()).toBe(0);
});

test("a template is chosen instead of typed", { tags: ["PROJ-72"] }, async () => {
  const path = join(home, "company.dotx");
  writeFileSync(path, reportTemplate());
  const { window } = await openDesktop();
  await window.evaluate(() => (location.hash = "#settings/templates.word"));
  const setting = window.getByRole("region", { name: "Template for Word", exact: true });
  const choosing = window.waitForEvent("filechooser");
  await setting.getByRole("button", { name: "Choose" }).click();
  await (await choosing).setFiles(path);
  await setting.getByText("This template can be used.").waitFor();
  expect(await setting.getByRole("textbox").inputValue()).toBe(path);
});

test("an expert tries a web app whose page reaches nothing else", { tags: ["WEB-1", "WEB-4"] }, async () => {
  const reached: string[] = [];
  const other = createServer(({ url }, response) => {
    reached.push(url!);
    response.setHeader("access-control-allow-origin", "*").end();
  }).listen(0, "127.0.0.1");
  other.on("upgrade", ({ url }, socket) => {
    reached.push(url!);
    socket.destroy();
  });
  await once(other, "listening");
  onTestFinished(() => void other.close());
  const elsewhere = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;

  const forge = await startForge();
  write("desktop/experts/dev/EXPERT.md", `---\nname: Developer\ndescription: Work about web apps\nrepositories: [${forge.address}]\n---\n`);
  const app = { repository: "pricer", command: "node server.mjs $PORT", path: `/?elsewhere=${elsewhere}` };
  // A page that is wider than its place gets smaller, and is still pressed at the right place.
  const steps = ["press Elsewhere", "width 1600", "press Delete", "press Leave"];
  const calls = [
    { name: "open_repository", args: { repository: "pricer" } },
    { name: "start_web_app", args: app },
    { name: "use_browser", args: { steps, picture: true } },
    { name: "use_browser", args: { steps: ["open /orders"] } },
  ];
  await restartWith({ words: ["Tried"], calls });
  const { electron, window } = await openDesktop();
  const body = await askExpert(window, calls);
  expect(reached).toEqual([]);
  for (const path of ["fetch", "beacon", "image", "script", "socket", "link"]) expect(body).toContain(`${elsewhere.slice(4)}/${path}`);
  expect(body).toContain("Delete it?");
  expect(body).toContain('/orders \\"Limits');
  expect(body).toMatch(/iVBORw0KGgo[\w+/=]{1000}/);
  const shown = await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((one) => one.isVisible()));
  expect(shown.toSorted()).toEqual([false, true]);
});

/** What the window shows of the page that the expert has opened, and how the user presses on it */
const tried = {
  /** Where it is in the window, or null if it is hidden */
  place: (electron: ElectronApplication) =>
    electron.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((one) => one.isVisible())!;
      return window.contentView.children.at(-1)?.getBounds() ?? null;
    }),
  /** Presses what has this text, as the mouse does. */
  press: (electron: ElectronApplication, text: string) =>
    electron.evaluate(async ({ webContents }, text) => {
      const page = webContents.getAllWebContents().find((one) => one.getURL().endsWith("/orders"))!;
      const find = `[...document.querySelectorAll("div")].find((one) => one.textContent === ${JSON.stringify(text)})`;
      const { x, y } = await page.executeJavaScript(`(({ x, y }) => ({ x: x + 5, y: y + 5 }))(${find}.getBoundingClientRect())`);
      for (const type of ["mouseDown", "mouseUp"] as const) {
        page.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 });
      }
    }, text),
};

test("the user sees the web app beside the conversation and takes it over", { tags: ["WEB-6", "WEB-7"] }, async () => {
  const forge = await startForge();
  write("desktop/experts/dev/EXPERT.md", `---\nname: Developer\ndescription: Work about web apps\nrepositories: [${forge.address}]\n---\n`);
  const calls = [
    { name: "open_repository", args: { repository: "pricer" } },
    { name: "start_web_app", args: { repository: "pricer", command: "node server.mjs $PORT", path: "/orders" } },
    { name: "use_browser", args: { steps: ["wait plain pressed", "press Delete"] } },
  ];
  await restartWith({ words: ["Tried"], calls });
  const { electron, window } = await openDesktop();
  const body = askExpert(window, calls);
  // What fails before it is needed is reported below.
  body.catch(() => {});

  const pane = window.getByRole("complementary", { name: "Browser" });
  await pane.getByText("waits for “plain pressed”").waitFor();
  const { x, y, width, height } = (await pane.locator(".place").boundingBox())!;
  const [left, top, right, bottom] = [x, y, x + width, y + height].map(Math.round) as [number, number, number, number];
  const beside = { x: left, y: top, width: right - left, height: bottom - top };
  await expect.poll(() => tried.place(electron)).toEqual(beside);

  await tried.press(electron, "Plain text");
  await pane.getByText("You have the page. Developer waits.").waitFor();
  await pane.getByRole("button", { name: "Give back to Developer" }).click();
  const said = await body;
  expect(said).toContain('The user has used the page. The steps from \\"press Delete\\" on were not taken');
  expect(said).not.toContain("Delete it?");

  // Closing the pane hides the page, which goes on.
  await pane.getByRole("button", { name: "Close the browser" }).click();
  await expect.poll(() => tried.place(electron)).toBeNull();
  await window.getByRole("button", { name: "Open beside" }).click();
  await expect.poll(() => tried.place(electron)).toEqual(beside);
});

/** Presses something on the page at this address and types a text there, as the user does. */
const onPage = (electron: ElectronApplication, url: string, target: string, text = "") =>
  electron.evaluate(
    async ({ webContents }, { url, target, keys }) => {
      const page = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
      const find = `document.querySelector(${JSON.stringify(target)}).getBoundingClientRect()`;
      const { x, y } = await page.executeJavaScript(`(({ x, y }) => ({ x: x + 5, y: y + 5 }))(${find})`);
      page.sendInputEvent({ type: "mouseMove", x: Math.round(x), y: Math.round(y) });
      for (const type of ["mouseDown", "mouseUp"] as const) {
        page.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 });
      }
      for (const keyCode of keys) {
        for (const type of ["keyDown", "char", "keyUp"] as const) page.sendInputEvent({ type, keyCode });
      }
    },
    { url, target, keys: text.split("") },
  );

test("the user and an agent use sites in the desktop app", { tags: ["WEB-9", "WEB-10", "WEB-11", "WEB-12"] }, async () => {
  const { site, address, done, visitors } = await startSite();
  const other = await startSite("127.0.0.1");
  const port = await freePort();
  const use = (...steps: string[]) => ({ by: "Look it up", name: "use_browser", args: { steps } });
  const calls = [
    use(`open ${other.address}/?elsewhere=http://localhost:${port}/`, "press Elsewhere"),
    use(`open ${address}/private`),
    use(`open ${address}`, "press Delete all"),
    use("press Beside this"),
  ];
  await restartWith({ words: ["Done"], calls });
  const { electron, window } = await openDesktop({ port });
  window.setDefaultTimeout(PATIENCE_MS);
  const send = async (text: string) => {
    await window.getByRole("textbox", { name: "Message" }).fill(text);
    await window.getByRole("button", { name: "Send", disabled: false }).click();
  };
  const pane = window.getByRole("complementary", { name: "Browser" });
  const tab = (name: string) => pane.getByRole("button", { name, exact: true });
  const answers = window.locator(".message.assistant");
  await send("Hello");
  await answers.getByText("Done").waitFor();

  // Nobody has to say that the user signs in. The app sees that they write a password.
  await window.getByRole("button", { name: "Browser", exact: true }).click();
  await pane.getByRole("textbox", { name: "Address" }).fill(`${site}/private`);
  await pane.getByRole("textbox", { name: "Address" }).press("Enter");
  await tab("Sign in").waitFor();
  await onPage(electron, `${address}/private`, "[type=password]", "secret\r");
  await tab("Limits").waitFor();

  await send("Look it up");
  const card = window.getByRole("region", { name: "Question" });
  for (const asked of [other.site, site]) {
    await card.getByText(`http://${asked}/`).waitFor();
    await card.getByText("because you have signed in in this browser").waitFor();
    await card.getByRole("button", { name: "Allow for this request" }).click();
  }
  await expect.poll(() => answers.count()).toBe(2);
  const body = JSON.stringify(azure.requests.at(-1)!.body);
  // Nothing in the browser reaches the app itself.
  expect(body).toContain(`http://localhost:${port}/ can't be opened`);
  // All tabs have the same sign-ins.
  expect(body).toContain("Tokyo has 30.");
  expect(body).toContain('The page asked \\"Delete all notes?\\" and got Cancel');
  expect(done).toEqual([]);
  expect(body).toContain("Swaps in yen");
  await tab("Day counts").waitFor();
  expect([...visitors]).toEqual([expect.stringMatching(/^Mozilla\/5\.0 \([^)]+\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Chrome\/[\d.]+ Safari\/[\d.]+$/)]);

  const shown = () =>
    electron.evaluate(({ BrowserWindow }) => {
      const views = BrowserWindow.getAllWindows().find((one) => one.isVisible())!.contentView.children;
      return views.map((view) => (view as WebContentsView).webContents?.getURL());
    });

  // A press on a page can name a part of it for the next message.
  const added = window.locator("footer .part");
  await tab("Day counts").click();
  await expect.poll(shown).toContain(`${address}/days`);
  await tab("Point at a part").click();
  await expect
    .poll(async () => {
      // Until Chrome waits for it, a press on the heading does nothing.
      await onPage(electron, `${address}/days`, "h1");
      return added.count();
    })
    .toBe(1);
  await added.getByText(`${site}/days: Day counts`).waitFor();
  // The user goes on with the message.
  const focused = () => electron.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL());
  await expect.poll(focused).toBe(window.url());
  await tab("Point at a part").click();
  await expect
    .poll(async () => {
      await electron.evaluate(({ webContents }, url) => {
        const page = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
        page.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
      }, `${address}/days`);
      return tab("Point at a part").count();
    })
    .toBe(1);
  await expect.poll(() => added.count()).toBe(1);

  // What a page asks the user is up to them.
  await electron.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
  });
  await tab("Notes").click();
  await expect.poll(shown).toContain(`${address}/`);
  await onPage(electron, `${address}/`, "#delete");
  await expect.poll(() => done).toEqual(["/delete all"]);
});

/** Runs this in the frame of the page at this address as if the user had pressed something there, once all has loaded. */
const inFrame = (electron: ElectronApplication, url: string, script: string) =>
  electron.evaluate(
    ({ webContents }, { url, script }) => {
      const page = webContents.getAllWebContents().find((one) => one.getURL() === url);
      return page?.isLoading() === false && page.mainFrame.frames[0]?.executeJavaScript(script, true);
    },
    { url, script },
  );

/** Moves the mouse or presses a key on the page at this address. `sendInputEvent` would not reach its frames. */
const sendTo = (electron: ElectronApplication, url: string, method: string, params: object) =>
  electron.evaluate(
    async ({ webContents }, { url, method, params }) => {
      const page = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
      await page.debugger.sendCommand(method, params);
    },
    { url, method, params },
  );

/** Opens a page of a site that has a page of another one in it, beside a conversation. */
async function openAround(path: string, calls: Parameters<typeof restartWith>[0]["calls"] = []) {
  const { address, done } = await startSite();
  const around = await startSite("127.0.0.1");
  const url = `${around.address}/around?of=${address}${path}`;
  await restartWith({ words: ["Done"], calls });
  const { electron, window } = await openDesktop();
  window.setDefaultTimeout(PATIENCE_MS);
  const send = async (text: string) => {
    await window.getByRole("textbox", { name: "Message" }).fill(text);
    await window.getByRole("button", { name: "Send", disabled: false }).click();
  };
  await send("Hello");
  await window.locator(".message.assistant").getByText("Done").waitFor();
  await window.getByRole("button", { name: "Browser", exact: true }).click();
  await window.getByRole("textbox", { name: "Address" }).fill(url);
  await window.getByRole("textbox", { name: "Address" }).press("Enter");
  return { electron, window, send, url, done };
}

test("the app notices a password however fast the page goes on, also in a frame of another site", { tags: ["WEB-11"] }, async () => {
  const calls = [{ by: "Look it up", name: "use_browser", args: { steps: ["open http://localhost:1"] } }];
  const { electron, window, send, url } = await openAround("/quick", calls);
  const field = "document.querySelector('input')";
  await expect.poll(() => inFrame(electron, url, `${field}.focus(); document.activeElement.type`)).toBe("password");
  await sendTo(electron, url, "Input.dispatchKeyEvent", { type: "keyDown", key: "s", text: "s" });
  await expect.poll(() => inFrame(electron, url, field)).toBeNull();

  await send("Look it up");
  await window.getByRole("region", { name: "Question" }).getByText("because you have signed in in this browser").waitFor();
});

test("a press that names a part does nothing in a frame of another site", { tags: ["WEB-12"] }, async () => {
  const { electron, window, url, done } = await openAround("/");
  const place = () =>
    electron.evaluate(async ({ webContents }, url) => {
      const page = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
      const find = (target: string) => `(({ x, y }) => ({ x, y }))(document.querySelector("${target}").getBoundingClientRect())`;
      const around = await page.executeJavaScript(find("iframe"));
      const button = (await page.mainFrame.frames[0]!.executeJavaScript(find("#save"))) as { x: number; y: number };
      return { x: around.x + button.x + 5, y: around.y + button.y + 5 };
    }, url);
  const mouse = async (type: string, more?: object) =>
    sendTo(electron, url, "Input.dispatchMouseEvent", { type, ...(await place()), ...more });
  /** Whether the page in the frame hears of the mouse */
  const hears = async () => {
    await inFrame(electron, url, "heard = false; onmousemove = () => (heard = true)");
    await mouse("mouseMoved");
    return inFrame(electron, url, "heard");
  };
  await expect.poll(() => inFrame(electron, url, "document.readyState")).toBe("complete");
  await expect.poll(hears).toBe(true);
  await window.getByRole("button", { name: "Point at a part" }).click();
  await expect.poll(hears).toBe(false);
  await mouse("mousePressed", { button: "left", clickCount: 1 });
  await mouse("mouseReleased", { button: "left", clickCount: 1 });
  await window.locator("footer .part").getByText(": Save").waitFor();
  expect(done).toEqual([]);

  // After that, the page has the mouse again.
  await expect.poll(hears).toBe(true);
  await mouse("mousePressed", { button: "left", clickCount: 1 });
  await mouse("mouseReleased", { button: "left", clickCount: 1 });
  await expect.poll(() => done).toEqual(["/save "]);
});

/** Offers builds from memory, as a release or a server of a company would. */
async function offerBuilds(files: Record<string, string | Buffer>): Promise<string> {
  const server: Server = createServer(({ url }, response) => {
    const file = files[url!.slice(1)];
    response.writeHead(file === undefined ? 404 : 200).end(file);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("offers another build, and says why it can't install it", { tags: ["APP-4"] }, async () => {
  const builds = await offerBuilds({
    "latest.json": JSON.stringify({ version: "99.0.0" }),
    "install.ps1": "Start-Sleep 1; throw 'No space left'",
    "install.sh": "sleep 1; echo 'No space left' >&2; exit 1",
  });
  const { electron } = await openDesktop({}, { env: { TSUKIBITO_BUILDS: builds } });
  const menu = ["Open tsukibito", "Update to 99.0.0", "Quit"];
  await expect.poll(() => iconMenu(electron)).toEqual(menu);
  const shown = electron.evaluate(
    ({ dialog }) =>
      new Promise<string[]>((resolve) => (dialog.showErrorBox = (...texts) => resolve(texts))),
  );
  await iconMenu(electron, menu[1]);
  await expect.poll(() => iconMenu(electron)).toContain("Downloading the update…");
  expect(await shown).toEqual(["The update failed", expect.stringContaining("No space left")]);
  expect(await iconMenu(electron)).toEqual(menu);
});

test("looks for another build again when it couldn't at first", { tags: ["APP-4"] }, async () => {
  let asked = 0;
  const server = createServer(({ socket }, response) => {
    asked++;
    if (asked === 1) socket.destroy();
    else if (asked === 2) response.writeHead(503).end();
    // The third one gets no answer.
    else if (asked > 3) response.end(JSON.stringify({ version: "99.0.0" }));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  // Doesn't wait, but keeps how long the app would have. The test itself says when a check takes too long.
  const probe = write(
    "probe.cjs",
    `const timers = require("node:timers/promises");
     const { setTimeout: sleep } = timers;
     const { timeout } = AbortSignal;
     globalThis.waits = [];
     timers.setTimeout = (ms, ...more) => {
       if (ms < 60_000) return sleep(ms, ...more);
       waits.push(ms / 60_000);
       return waits.length > 3 ? new Promise(() => {}) : sleep(1);
     };
     AbortSignal.timeout = (ms) => {
       if (ms !== 30_000) return timeout(ms);
       const controller = new AbortController();
       globalThis.giveUp = () => controller.abort();
       return controller.signal;
     };
     require("node:module").syncBuiltinESMExports();`,
  );
  type Probe = { waits: number[]; giveUp: () => void };
  const env = { TSUKIBITO_BUILDS: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  const { electron } = await openDesktop({}, { env, probe });
  await expect.poll(() => asked).toBe(3);
  await electron.evaluate(() => (globalThis as unknown as Probe).giveUp());
  await expect.poll(() => iconMenu(electron)).toContain("Update to 99.0.0");
  const waits = () => electron.evaluate(() => (globalThis as unknown as Probe).waits);
  await expect.poll(waits).toEqual([1, 2, 4, 240]);
});

const run = promisify(execFile);

test.runIf(WINDOWS)("changes nothing on Windows when a download fails", { tags: ["APP-1"] }, async () => {
  const builds = await offerBuilds({});
  const env = { ...process.env, LOCALAPPDATA: home, TEMP: home };
  const script = `$url = '${builds}'; iex (Get-Content -Raw desktop/install.ps1)`;
  await expect(run("powershell.exe", ["-NoProfile", "-Command", script], { env })).rejects.toThrow("404");
  expect(existsSync(join(home, "Programs"))).toBe(false);
});

/** How the script installs the app on a Mac and on Linux. It runs on both for both. */
const MAC_BUILD = {
  uname: "Darwin arm64",
  app: "Applications/tsukibito.app",
  program: "Contents/MacOS/tsukibito",
  start: (app: string) => `open -n ${app}\n`,
  file: "tsukibito-darwin-arm64.zip",
  packed: "tsukibito.app",
  pack: ["zip", "-qr"],
};
const LINUX_BUILD: typeof MAC_BUILD = {
  uname: "Linux x86_64",
  app: ".local/share/tsukibito",
  program: "tsukibito",
  start: (app) => `setsid ${app}/tsukibito\n`,
  file: "tsukibito-linux-x64.tar.gz",
  packed: "tsukibito-linux-x64",
  pack: ["tar", "-czf"],
};

/**
 * Runs the script on a pretended system, whose programs note the calls in a file. With `ubuntu`, that
 * system asks for a rule before it allows a sandbox, and `sudo` is what the administrator does.
 */
function install(builds: string, { uname }: typeof MAC_BUILD, { ubuntu = false, sudo = "exit 1" } = {}) {
  const note = `echo "$(basename "$0")" "$@" >> "${join(home, "calls")}"`;
  const cat = `case "$1" in /proc/*) echo ${ubuntu ? 1 : 0} ;; *) exec /bin/cat "$@" ;; esac`;
  const tools = { uname: `echo ${uname}`, open: note, setsid: note, sudo, cat, id: "echo someone" };
  for (const [name, script] of Object.entries(tools)) {
    chmodSync(write(`tools/${name}`, `#!/bin/sh\n${script}\n`), 0o755);
  }
  const PATH = [join(home, "tools"), process.env.PATH].join(delimiter);
  return run("sh", ["desktop/install.sh", builds], { env: { ...process.env, HOME: home, XDG_DATA_HOME: "", PATH } });
}

/** Makes a build whose program notes its calls, and ends with a code. */
async function packBuild(version: string, code: number, { program, packed, pack, file }: typeof MAC_BUILD) {
  // Goes on for a moment after it has been asked to end, as the real app does.
  const script = `#!/bin/sh\necho ${version} "$@" >> "${join(home, "calls")}"\nsleep 0.5 &\nexit ${code}\n`;
  chmodSync(write(`pack/${packed}/${program}`, script), 0o755);
  const [name, ...args] = pack;
  await run(name!, [...args, `../${file}`, packed], { cwd: join(home, "pack") });
  return readFileSync(join(home, file));
}

const calls = () => readFileSync(join(home, "calls"), "utf8");

describe.skipIf(WINDOWS).each([MAC_BUILD, LINUX_BUILD])("the script for $uname", (build) => {
  test("changes nothing when a download fails", { tags: ["APP-1"] }, async () => {
    await expect(install(await offerBuilds({}), build)).rejects.toThrow("404");
    expect(existsSync(join(home, build.app))).toBe(false);
  });

  test("replaces the app once it has closed, also one that can't start", { tags: ["APP-1"] }, async () => {
    const files: Record<string, Buffer> = {};
    const builds = await offerBuilds(files);
    for (const [version, code] of [["1.0.0", 0], ["1.1.0", 134], ["1.2.0", 0]] as const) {
      files[build.file] = await packBuild(version, code, build);
      await install(`${builds}/`, build);
    }
    const app = join(home, build.app);
    expect(readFileSync(join(app, build.program), "utf8")).toContain("1.2.0");
    // The last app may start a moment after the script has ended.
    const start = build.start(app);
    await expect.poll(calls).toBe(`${start}1.0.0 --quit\n${start}1.1.0 --quit\n${start}`);
  });
});

test.skipIf(WINDOWS)("asks an administrator of Ubuntu to allow the sandbox", { tags: ["APP-1"] }, async () => {
  const builds = await offerBuilds({ [LINUX_BUILD.file]: await packBuild("1.0.0", 0, LINUX_BUILD) });
  const app = join(home, LINUX_BUILD.app);
  const rule = `profile tsukibito-someone "${app}/tsukibito" flags=(unconfined) {\n  userns,\n}`;
  await expect(install(builds, LINUX_BUILD, { ubuntu: true })).rejects.toThrow(rule);
  expect(existsSync(app)).toBe(false);

  // What it gets: sh -c <script> sh <the rule> <its place>
  const sudo = `cat "$5" >> "${join(home, "calls")}"; echo "for $6" >> "${join(home, "calls")}"`;
  await install(builds, LINUX_BUILD, { ubuntu: true, sudo });
  await expect.poll(calls).toContain(LINUX_BUILD.start(app));
  expect(calls()).toContain(`${rule}\nfor /etc/apparmor.d/tsukibito-someone\n`);
});

test("finds the programs that the terminal finds", { tags: ["APP-9"] }, () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("PATH", "/usr/bin");
  useShellPath(join(home, "no-shell"));
  expect(process.env.PATH).toBe("/usr/bin");

  if (WINDOWS) return;
  mkdirSync(join(home, "shell"));
  // A shell in the group of the app would stop at a terminal that somebody else uses.
  const leads = `[ "$(/bin/ps -o pgid= -p $$ | tr -d ' ')" = $$ ] || exit 1`;
  const shell = write("shell/sh", `#!/bin/sh\necho Welcome\n${leads}\nPATH=/opt/tools:/usr/bin exec "$2"\n`);
  chmodSync(shell, 0o755);
  useShellPath(shell);
  expect(process.env.PATH).toBe("/opt/tools:/usr/bin");
});
