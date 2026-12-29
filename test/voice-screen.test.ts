import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { configPath } from "../server/config.ts";
import type { Term } from "../shared/glossary.ts";
import { ja } from "../shared/locales/ja.ts";
import { SAMPLE_RATE, type SpeechView } from "../shared/speech.ts";
import { message, microphone, open, page, person, readyToSend, reply, tab } from "./browser.ts";
import type { FakeSpeech } from "./fake-transcribe.ts";
import { addExpert, write } from "./folders.ts";
import { azure, changeSetting, createChat, FIRST, get, home, post, settle } from "./harness.ts";
import { JAPANESE_SPEECH } from "./multilingual.ts";
import { PATIENCE_MS } from "./patience.ts";
import { fakeSpeechModel, given, recording, startFakeHub, voice } from "./speech.ts";

// Voice input on the screen, with a real recording from a pretended microphone.

declare global {
  interface Window {
    MediaStreamTrackProcessor: new (given: object) => { readable: ReadableStream };
  }
}

const button = (name: string) => page.getByRole("button", { name, exact: true });
const press = () => button("Speak").click();
const question = () => page.getByRole("region", { name: "Switch on voice input?" });
const recordingBar = () => page.getByRole("group", { name: "Recording" });
const text = () => message().inputValue();
const voiceSettings = () => page.getByRole("region", { name: "Voice input", exact: true });
const glossary = () => page.getByRole("region", { name: "Glossary", exact: true });
const settingsFile = () => JSON.parse(readFileSync(configPath(home), "utf8"));
const modelState = async () => (await get<SpeechView>("/api/speech")).model.state;
const terms = () => get<Term[]>("/api/glossary");

beforeEach(async () => {
  writeFileSync(microphone, recording(voice));
  await page.context().grantPermissions(["microphone"]);
});

/** Opens the screen with voice input switched on. */
async function openReady(hears: FakeSpeech["hears"], fails?: string) {
  const { url } = await startFakeHub(fakeSpeechModel({ hears, fails }));
  await changeSetting("voice", { transcribe: "here", modelSource: url });
  await post("/api/speech/model", {});
  await vi.waitFor(async () => expect(await modelState()).toBe("ready"), PATIENCE_MS);
  await open();
}

/** Speaks until the volume shows that something has been recorded. */
async function speak() {
  await press();
  await recordingBar().locator("time", { hasText: "0:01" }).waitFor();
  await button("Make text").click();
}

test("the microphone asks first, and is ready once the model is there", { tags: ["VOICE-1", "VOICE-2", "VOICE-3"] }, async () => {
  const release = Promise.withResolvers<void>();
  const { url } = await startFakeHub(fakeSpeechModel({ hears: "is the PLA red?" }), { until: release.promise });
  await changeSetting("voice.modelSource", url);
  await open();
  await press();
  await question().getByText(url.replace("http://", "")).waitFor();
  await button("Later").click();
  await question().waitFor({ state: "detached" });
  expect(settingsFile().voice.transcribe).toBeUndefined();

  await press();
  await button("Switch on").click();
  await page.getByRole("progressbar", { name: "Fetching the model" }).waitFor();
  expect(settingsFile().voice.transcribe).toBe("here");
  // Nobody has to wait for it.
  await message().fill("Hello");
  await readyToSend();
  await message().press("Enter");
  await reply().filter({ hasText: "Certainly" }).waitFor();
  release.resolve();
  await page.getByText("Voice input is ready.").waitFor();

  await message().fill("Why ?");
  await message().press("ArrowLeft");
  await speak();
  await expect.poll(text).toBe("Why is the PLA red??");
  // Typing goes on right behind it, and only the user sends it.
  await page.keyboard.type(" So");
  expect(await text()).toBe("Why is the PLA red? So?");
  expect(azure.requests).toHaveLength(1);
});

test("the user hears that the model is there after looking at something else", { tags: ["VOICE-3"] }, async () => {
  const release = Promise.withResolvers<void>();
  const { url } = await startFakeHub(fakeSpeechModel({ hears: "" }), { until: release.promise });
  await changeSetting("voice", { transcribe: "here", modelSource: url });
  await open();
  await press();
  await button("Fetch").click();
  await page.getByRole("progressbar").waitFor();

  // The message field is gone when it gets the answer that the model is there.
  const left = Promise.withResolvers<void>();
  await page.route("**/api/speech", async (route) => {
    await left.promise;
    await route.continue();
  });
  await page.waitForRequest("**/api/speech");
  await tab("Tasks").click();
  await button("Speak").waitFor({ state: "detached" });
  release.resolve();
  await expect.poll(modelState).toBe("ready");
  const answered = page.waitForResponse("**/api/speech");
  left.resolve();
  await answered;

  await page.goBack();
  await page.getByText("Voice input is ready.").waitFor();
});

test("fetching the model can be stopped on the screen", { tags: ["VOICE-3"] }, async () => {
  const { url } = await startFakeHub(fakeSpeechModel({ hears: "" }), { until: new Promise(() => {}) });
  await changeSetting("voice", { transcribe: "here", modelSource: url });
  await open();
  await press();
  await button("Fetch").click();
  await button("Stop").click();
  await page.getByRole("progressbar").waitFor({ state: "detached" });
  expect(await modelState()).toBe("none");
});

test("the screen says why there is no model", { tags: ["VOICE-3", "VOICE-12"] }, async () => {
  const { url } = await startFakeHub(fakeSpeechModel({ hears: "" }), { breaks: true });
  await changeSetting("voice.modelSource", url);
  await open();
  await message().fill("Typed");
  await press();
  await button("Switch on").click();
  await page.getByRole("alert").filter({ hasText: "The model" }).waitFor();
  expect(await text()).toBe("Typed");
});

test("the user can do without the microphone", { tags: ["VOICE-2"] }, async () => {
  await open();
  await press();
  await button("No microphone").click();
  await page.getByText("There is no microphone any more.").waitFor();
  expect(await button("Speak").count()).toBe(0);
  expect(settingsFile().voice).toEqual({ transcribe: "off" });

  // The settings bring it back.
  await page.getByText("There is no microphone any more.").getByRole("link").click();
  await page.getByRole("radio", { name: "Ask when I press the microphone" }).click();
  await expect.poll(() => settingsFile().voice?.transcribe).toBeUndefined();
  await page.goBack();
  await button("Speak").waitFor();
});

test("Esc throws the recording away, and Enter makes text of it", { tags: ["VOICE-1"] }, async () => {
  await openReady("Right.");
  await message().fill("Typed. ");
  await press();
  await recordingBar().waitFor();
  await page.keyboard.press("Escape");
  await recordingBar().waitFor({ state: "detached" });
  expect(await text()).toBe("Typed. ");
  expect(given()).toEqual([]);

  await press();
  await recordingBar().locator("time", { hasText: "0:01" }).waitFor();
  await page.keyboard.press("Enter");
  await expect.poll(text).toBe("Typed. Right.");
  expect(azure.requests).toEqual([]);
});

test("the recording shows once there is sound", { tags: ["VOICE-1"] }, async () => {
  await openReady("");
  await page.evaluate(() => {
    const Real = window.MediaStreamTrackProcessor;
    async function start() {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      Object.assign(window, { hasSound: true });
    }
    window.MediaStreamTrackProcessor = class {
      readable: ReadableStream;
      constructor(given: object) {
        this.readable = new Real(given).readable.pipeThrough(new TransformStream({ start }));
      }
    };
  });
  await press();
  await recordingBar().waitFor();
  expect(await page.evaluate(() => "hasSound" in window)).toBe(true);
});

test("a recording is complete, also right after another one and while the page is busy", { tags: ["VOICE-1"] }, async () => {
  await openReady("Right.");
  await press();
  await recordingBar().waitFor();
  await page.keyboard.press("Escape");
  await press();
  await recordingBar().waitFor();
  const spoken = await page.evaluate(() => {
    const begin = performance.now();
    while (performance.now() < begin + 1500);
    return (performance.now() - begin) / 1000;
  });
  const sent = page.waitForRequest("**/api/speech?*");
  await page.keyboard.press("Enter");
  const bytes = Number(await (await sent).headerValue("content-length"));
  // What was on its way when the recording ended may be missing.
  expect(bytes / 2 / SAMPLE_RATE).toBeGreaterThan(spoken - 0.1);
});

/** Somebody who pauses often. The microphone speaks before the app listens, so nobody knows which pause ends the first piece. */
const withPauses = recording((time) => (time < 1 ? voice(time) : 0));
const clock = (time: RegExp) => recordingBar().locator("time", { hasText: time }).waitFor();
/** Speaks until the first piece is almost long enough. */
async function pressAndSpeak() {
  writeFileSync(microphone, withPauses);
  await press();
  await clock(/0:(0[7-9]|[1-5])/);
}
/** Waits until the user has said something after the first piece. */
const goOn = () => clock(/0:(1[2-9]|[2-5])/);

/** Holds back the answer to the next recording, and returns what lets it go. */
async function holdNext() {
  const held = Promise.withResolvers<void>();
  const arrived = Promise.withResolvers<void>();
  await page.route("**/api/speech?*", async (route) => {
    const response = await route.fetch();
    arrived.resolve();
    await held.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  return { arrived: arrived.promise, release: held.resolve };
}

test("what was said before a pause becomes text while the user goes on", { tags: ["VOICE-1", "VOICE-16"] }, async () => {
  await openReady(["The via is red.", "Check the limit."]);
  await message().fill("Note:");
  await pressAndSpeak();
  await expect.poll(text).toBe("Note: The via is red.");
  // The user corrects it before the rest comes, and is asked about that at the end.
  await message().fill("Note: The Vega is red.");
  await goOn();
  await button("Make text").click();
  await expect.poll(text).toBe("Note: The Vega is red. Check the limit.");
  await page.getByText('Write "Vega" instead of "via" from now on?').waitFor();
});

test("the pieces of a recording keep their order", { tags: ["VOICE-16"] }, async () => {
  await openReady(["The PLA is red.", "Check the limit."]);
  const { arrived, release } = await holdNext();
  await pressAndSpeak();
  await arrived;
  await goOn();
  const second = page.waitForResponse("**/api/speech?*");
  await button("Make text").click();
  await second;
  expect(await text()).toBe("");
  release();
  await expect.poll(text).toBe("The PLA is red. Check the limit.");
});

test("Esc takes back the text of a recording, too", { tags: ["VOICE-1", "VOICE-16"] }, async () => {
  await openReady("The PLA is red.");
  await message().fill("Say this");
  await message().evaluate((field: HTMLTextAreaElement) => field.setSelectionRange("Say ".length, field.value.length));
  await pressAndSpeak();
  await expect.poll(text).toBe("Say The PLA is red.");
  await message().press("Escape");
  await expect.poll(text).toBe("Say this");
});

test("what becomes text after Esc doesn't come any more", { tags: ["VOICE-1"] }, async () => {
  await openReady(["Not wanted.", "The RTPL is green."]);
  const { arrived, release } = await holdNext();
  await pressAndSpeak();
  await arrived;
  await message().press("Escape");
  const late = page.waitForResponse("**/api/speech?*");
  release();
  await late;
  await speak();
  await expect.poll(text).toBe("The RTPL is green.");
});

test("a recording ends once a piece can't become text", { tags: ["VOICE-12"] }, async () => {
  await openReady("", "out of memory");
  await message().fill("Typed");
  await pressAndSpeak();
  await page.getByRole("alert").filter({ hasText: "out of memory" }).waitFor();
  expect(await recordingBar().count()).toBe(0);
  expect(await text()).toBe("Typed");
});

/** Makes Chrome work as Safari and Firefox do, with this volume at each time in seconds, or with none. */
async function onlyFiles(volume?: (time: number) => number) {
  await page.evaluate((volume) => {
    Reflect.deleteProperty(window, "MediaStreamTrackProcessor");
    const measure: ((time: number) => number) | null = volume ? new Function(`return ${volume}`)() : null;
    const begin = performance.now();
    const passed = () => (measure ? (performance.now() - begin) / 1000 : 0);
    // The real one stands still now and then in Chrome on a Mac.
    Object.defineProperty(AudioContext.prototype, "currentTime", { get: passed });
    AnalyserNode.prototype.getFloatTimeDomainData = function (samples) {
      const now = passed();
      samples.forEach((_, at) => (samples[at] = measure ? measure(now - (samples.length - at) / this.context.sampleRate) : 0));
    };
  }, volume?.toString());
}
/** How many seconds each recording has that the page sends from now on */
function secondsSent() {
  const sent: Promise<number>[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/speech?")) sent.push(request.headerValue("content-length").then((bytes) => Number(bytes) / 2 / SAMPLE_RATE));
  });
  return () => Promise.all(sent);
}

test("text comes at a pause in Safari and Firefox, too", { tags: ["VOICE-1", "VOICE-16"] }, async () => {
  await openReady(["The PLA is red.", "Check the limit."]);
  await onlyFiles((time) => (time % 2 < 1 ? 0.2 : 0));
  const seconds = secondsSent();
  await pressAndSpeak();
  await expect.poll(text).toBe("The PLA is red.");
  await goOn();
  await button("Make text").click();
  await expect.poll(text).toBe("The PLA is red. Check the limit.");
  // Nothing is missing where one file ends and the next one begins.
  const [first = 0, second = 0] = await seconds();
  expect(first).toBeGreaterThan(7);
  expect(first + second).toBeGreaterThan(11.5);
});

test("without a pause that Safari or Firefox finds, the text comes at the end", { tags: ["VOICE-1", "VOICE-16"] }, async () => {
  await openReady("The PLA is red.");
  await onlyFiles();
  const seconds = secondsSent();
  await speak();
  await expect.poll(text).toBe("The PLA is red.");
  expect(await seconds()).toEqual([expect.any(Number)]);
  expect((await seconds())[0]).toBeGreaterThan(1);
});

test("a recording ends by itself and is not kept", { tags: ["VOICE-7"] }, async () => {
  await openReady("That was long.");
  await page.clock.install();
  await press();
  await recordingBar().locator("i").nth(20).waitFor({ state: "attached" });
  await page.clock.fastForward("04:30");
  expect(await recordingBar().count()).toBe(1);
  await page.clock.fastForward("00:30");
  await expect.poll(text).toBe("That was long.");
  expect(readdirSync(join(home, "speech")).filter((name) => !name.includes(".gguf"))).toEqual([]);
});

test("silence gives no text but the reason", { tags: ["VOICE-6"] }, async () => {
  await openReady("PLA RTPL SABR");
  writeFileSync(microphone, recording(() => 0));
  await message().fill("Typed");
  await speak();
  await page.getByText("No voice was heard").waitFor();
  expect(await text()).toBe("Typed");
  expect(given()).toEqual([]);
  // It is gone once the user goes on.
  await message().fill("Typed more");
  await page.getByText("No voice was heard").waitFor({ state: "detached" });
});

test("the screen says why the microphone can't be used", { tags: ["VOICE-12"] }, async () => {
  await page.context().clearPermissions();
  await openReady("");
  await message().fill("Typed");
  await press();
  await page.getByRole("alert").getByText("may not use the microphone").waitFor();
  expect(await text()).toBe("Typed");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Requested device not found", "NotFoundError");
    };
  });
  await press();
  await page.getByRole("alert").getByText("Requested device not found").waitFor();
});

/** Pretends that the browser knows these microphones, the usual one first, and notes how each is opened. */
async function pretendMicrophones(names: string[], isAllowed = true) {
  await page.addInitScript(([names, isAllowed]) => {
    const { mediaDevices } = navigator;
    const { getUserMedia } = mediaDevices;
    const devices = [{ deviceId: "default", label: `Default - ${names[0]}`, groupId: "0" }].concat(
      names.map((label, index) => ({ deviceId: `id-${index}`, label, groupId: `${index}` })),
    );
    const opened: object[] = [];
    Object.assign(window, { opened });
    mediaDevices.enumerateDevices = async () =>
      devices.map((device) => ({ ...device, label: isAllowed ? device.label : "", kind: "audioinput" }) as MediaDeviceInfo);
    mediaDevices.getUserMedia = async ({ audio }: { audio: { deviceId?: { exact: string } } }) => {
      opened.push(audio);
      isAllowed = true;
      const stream = await getUserMedia.call(mediaDevices, { audio: true });
      const deviceId = audio.deviceId?.exact ?? "default";
      stream.getAudioTracks()[0]!.getSettings = () => ({ deviceId });
      return stream;
    };
  }, [names, isAllowed] as const);
  /** The ids of those that were opened, and undefined where the browser decided */
  return async () => {
    const opened = await page.evaluate(() => (window as unknown as { opened: { deviceId?: { exact: string } }[] }).opened);
    for (const each of opened) expect(each).toMatchObject({ echoCancellation: false, noiseSuppression: false });
    return opened.map(({ deviceId }) => deviceId?.exact);
  };
}

const chosenMicrophone = () => page.getByRole("combobox", { name: "Microphone" });
const nameOfMicrophone = () => chosenMicrophone().locator("option:checked").textContent();

test("a phone nearby is no microphone unless the user chooses it", { tags: ["VOICE-13"] }, async () => {
  const opened = await pretendMicrophones(["Kim's iPhone Microphone", "Built-in Microphone", "Headset"]);
  await openReady("Right.");
  await press();
  await recordingBar().waitFor();
  expect(await nameOfMicrophone()).toBe("Built-in Microphone");
  expect(await opened()).toEqual(["id-1"]);

  await chosenMicrophone().selectOption("Kim's iPhone Microphone");
  await expect.poll(opened).toEqual(["id-1", "id-0"]);
  await recordingBar().locator("time", { hasText: "0:01" }).waitFor();
  expect(await nameOfMicrophone()).toBe("Kim's iPhone Microphone");
  expect(settingsFile().voice.microphone).toBe("Kim's iPhone Microphone");
  await button("Make text").click();
  await expect.poll(text).toBe("Right.");
  await press();
  await expect.poll(opened).toEqual(["id-1", "id-0", "id-0"]);
});

test("the names of the microphones are known only after the user has allowed them", { tags: ["VOICE-13"] }, async () => {
  const opened = await pretendMicrophones(["Kim's iPhone Microphone", "Built-in Microphone"], false);
  await openReady("");
  await press();
  await recordingBar().waitFor();
  expect(await nameOfMicrophone()).toBe("Built-in Microphone");
  expect(await opened()).toEqual([undefined, "id-1"]);
});

test("the usual microphone is used if there is no phone", { tags: ["VOICE-13"] }, async () => {
  const opened = await pretendMicrophones(["Headset", "Built-in Microphone"]);
  await openReady("");
  // One that isn't there now
  await changeSetting("voice.microphone", "Microphone at work");
  await press();
  await recordingBar().waitFor();
  expect(await nameOfMicrophone()).toBe("Headset");
  expect(await opened()).toEqual([undefined]);
});

test("the user speaks the language of the app or another one", { tags: ["VOICE-14"] }, async () => {
  await openReady("Yes.");
  await speak();
  await expect.poll(text).toBe("Yes.");
  await page.evaluate(() => (location.hash = "#settings"));
  await voiceSettings().getByRole("combobox", { name: "Language that you speak" }).selectOption(ja.languageName);
  await expect.poll(() => settingsFile().voice.language).toBe("ja");
  await page.evaluate(() => (location.hash = ""));
  await speak();
  await expect.poll(() => given().map(({ language }) => language)).toEqual(["en", "ja"]);
});

test("the user sees what was put right, takes it back and teaches it", { tags: ["VOICE-8", "VOICE-9", "VOICE-10"] }, async () => {
  addExpert("pla", "PLA watch");
  write("experts/pla/knowledge/smile.md", `${JAPANESE_SPEECH.notes}\n`.repeat(2));
  await post("/api/glossary", { write: "Vega", heard: [JAPANESE_SPEECH.vega], origin: "own" });
  await openReady(JAPANESE_SPEECH.heard);
  await speak();
  await expect.poll(text).toBe(JAPANESE_SPEECH.right);
  await page.getByText(`${JAPANESE_SPEECH.vega} → Vega`).waitFor();
  await page.getByText("Written as in the glossary: PLA").waitFor();
  await button("Take back").click();
  await expect.poll(text).toBe(JAPANESE_SPEECH.heard);

  const smile = JAPANESE_SPEECH.smile;
  await message().fill((await text()).replace(smile, "smile"));
  const offer = page.getByText(`Write "smile" instead of "${smile}" from now on?`);
  await offer.waitFor();
  await button("Don't remember").click();
  await offer.waitFor({ state: "detached" });
  // The user goes on writing and corrects something else after that.
  await message().press("End");
  await page.keyboard.type(" Thanks.");
  const limit = JAPANESE_SPEECH.limit;
  await message().fill((await text()).replace(limit, "limit"));
  await page.getByText(`Write "limit" instead of "${limit}" from now on?`).waitFor();
  await button("Remember").click();
  await page.getByText('The glossary will write "limit" from now on.').waitFor();
  expect(await terms()).toContainEqual({ write: "limit", heard: [limit], origin: "learned", sources: [] });
});

test("an earlier message is no correction of what was said", { tags: ["VOICE-10", "CHAT-14"] }, async () => {
  addExpert("pla", "PLA watch");
  await post("/api/glossary", { write: "Vega", heard: [JAPANESE_SPEECH.vega], origin: "own" });
  await post(`/api/chats/${await createChat()}/messages`, { text: "Look at the limits", model: FIRST });
  await settle();
  await openReady(JAPANESE_SPEECH.heard);
  await person("PLA watch").first().waitFor();
  await speak();
  const fixed = page.getByText(`${JAPANESE_SPEECH.vega} → Vega`);
  await fixed.waitFor();
  await message().press("ArrowUp");
  await expect.poll(text).toBe("Look at the limits");
  await fixed.waitFor({ state: "detached" });
});

test("the settings have the model and the glossary", { tags: ["VOICE-3", "VOICE-4", "VOICE-11"] }, async () => {
  addExpert("pla", "PLA watch");
  write("experts/pla/knowledge/smile.md", `${JAPANESE_SPEECH.notes}\n`.repeat(2));
  const { url } = await startFakeHub(fakeSpeechModel({ hears: "" }));
  await changeSetting("voice.modelSource", url);
  await open();
  await press();
  await question().getByRole("link").click();
  await voiceSettings().getByRole("radio", { name: "On this computer" }).click();
  await voiceSettings().getByRole("button", { name: /^Fetch the model/ }).click();
  await voiceSettings().getByText("The model is on this computer").waitFor();
  await button("Delete the model").click();
  await voiceSettings().getByRole("button", { name: /^Fetch the model/ }).waitFor();
  expect(existsSync(join(home, "speech"))).toBe(false);

  const row = (term: string) => glossary().getByRole("row").filter({ hasText: term });
  await row("Expected Shortfall").getByText("PLA watch").waitFor();
  await page.getByLabel("Term", { exact: true }).fill("SABR");
  await page.getByLabel("Mistake to put right").fill(JAPANESE_SPEECH.sabr);
  await button("Add").click();
  await row("SABR").getByText(JAPANESE_SPEECH.sabr).waitFor();
  await page.getByLabel("Term", { exact: true }).fill("SABR");
  await button("Add").click();
  await glossary().getByRole("alert").waitFor();

  await button("Remove Vega").click();
  await row("Vega").waitFor({ state: "detached" });
  expect((await terms()).map(({ write }) => write)).not.toContain("Vega");
  await button("Undo").click();
  await row("Vega").waitFor();
  // Neither is there a notice left, nor does the term count as the user's own.
  await button("Undo").waitFor({ state: "detached" });
  expect((await terms()).find(({ write }) => write === "Vega")).toMatchObject({ origin: "found" });
});
