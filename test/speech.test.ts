import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { SPEECH_MODEL } from "../server/speechModel.ts";
import type { Spoken, SpeechView } from "../shared/speech.ts";
import { app, changeSetting, get, home, ORIGIN, post } from "./harness.ts";
import { PATIENCE_MS } from "./patience.ts";
import { expectModel, fakeSpeechModel, given, QUICK_BACKEND, recording, startFakeHub, voice } from "./speech.ts";

const speech = () => get<SpeechView>("/api/speech");
const fetchModel = () => post("/api/speech/model", {});
const deleteModel = () => app.request(`${ORIGIN}/api/speech/model`, { method: "DELETE" });
const say = (sound = recording(voice), about = "") =>
  app.request(`${ORIGIN}/api/speech${about}`, { method: "POST", body: sound });
const files = () => (existsSync(join(home, "speech")) ? readdirSync(join(home, "speech")) : []);

async function untilFetched() {
  await vi.waitFor(async () => expect((await speech()).model.state).not.toBe("loading"), PATIENCE_MS);
  return (await speech()).model;
}

/** Switches voice input on, with a model that is there already. */
async function useFake(fake: Parameters<typeof fakeSpeechModel>[0]) {
  const { url } = await startFakeHub(fakeSpeechModel(fake));
  await changeSetting("voice", { transcribe: "here", modelSource: url });
  await fetchModel();
  expect(await untilFetched()).toMatchObject({ state: "ready", problem: null });
}

test("a recording becomes text on this computer", { tags: ["VOICE-3", "VOICE-7"] }, async () => {
  await useFake({ hears: " Why is the PLA red? " });
  // It is loaded before anybody speaks.
  await expect.poll(files).toContain(`${SPEECH_MODEL.file}.loaded`);
  expect((await post("/api/speech/begin", {})).status).toBe(204);
  const spoken = await (await say()).json();
  expect(spoken).toMatchObject({ text: "Why is the PLA red?", fixed: [] } satisfies Partial<Spoken>);
  // Only the model is on the disk, and what the fake has noted.
  expect(files()).toEqual([SPEECH_MODEL.file, `${SPEECH_MODEL.file}.given`, `${SPEECH_MODEL.file}.loaded`]);
});

test("the model comes from the place in the settings", { tags: ["VOICE-3", "VOICE-4"] }, async () => {
  expect(await speech()).toMatchObject({ place: null, source: "https://huggingface.co", model: { state: "none" } });
  vi.stubEnv("TSUKIBITO_MODELS", "https://models.example.com");
  expect((await speech()).source).toBe("https://models.example.com");

  const content = expectModel(Buffer.from("a model"));
  const release = Promise.withResolvers<void>();
  const { url, requests } = await startFakeHub(content, { until: release.promise });
  vi.stubEnv("HF_TOKEN", "made-up");
  await changeSetting("voice.modelSource", `${url}/mirror/`);
  await fetchModel();
  await vi.waitFor(async () => {
    const { state, loaded, size } = (await speech()).model;
    expect({ state, loaded, size }).toEqual({ state: "loading", loaded: 3, size: 7 });
  }, PATIENCE_MS);
  release.resolve();
  expect(await untilFetched()).toMatchObject({ state: "ready", loaded: 7 });
  const { repository, revision, file } = SPEECH_MODEL;
  expect(requests).toMatchObject([
    { url: `/mirror/${repository}/resolve/${revision}/${file}`, headers: { authorization: "Bearer made-up" } },
  ]);
  // It is there, so nothing is asked again.
  await fetchModel();
  expect(requests).toHaveLength(1);

  await deleteModel();
  expect(await speech()).toMatchObject({ model: { state: "none", loaded: 0 } });
  expect(files()).toEqual([]);
});

test("the model can come from a folder", { tags: ["VOICE-4"] }, async () => {
  const folder = mkdtempSync(join(home, "models-"));
  expectModel(Buffer.from("a model"));
  await changeSetting("voice.modelSource", folder);
  await fetchModel();
  const missing = { code: "speech-model-missing", detail: join(folder, SPEECH_MODEL.file) };
  expect(await untilFetched()).toMatchObject({ state: "none", problem: missing });

  writeFileSync(join(folder, SPEECH_MODEL.file), "a model");
  await fetchModel();
  expect(await untilFetched()).toMatchObject({ state: "ready", problem: null });
});

test("another file than the model is refused", { tags: ["VOICE-4"] }, async () => {
  expectModel(Buffer.from("a model"));
  const { url } = await startFakeHub(Buffer.from("a virus"));
  await changeSetting("voice.modelSource", url);
  await fetchModel();
  expect(await untilFetched()).toMatchObject({ state: "none", problem: { code: "speech-model-wrong" } });
  expect(files()).toEqual([]);
});

test.for([{ ranges: true }, { ranges: false }])(
  "a broken download goes on where it ended (ranges: $ranges)",
  { tags: ["VOICE-3"] },
  async ({ ranges }) => {
    const release = Promise.withResolvers<void>();
    const options = { breaks: true, until: release.promise, ranges };
    const { url, requests, hub } = await startFakeHub(expectModel(Buffer.from("a model")), options);
    await changeSetting("voice.modelSource", url);
    await fetchModel();
    const part = join(home, "speech", `${SPEECH_MODEL.file}.part`);
    await vi.waitFor(() => expect(readFileSync(part, "utf8")).toBe("a m"), PATIENCE_MS);
    release.resolve();
    expect(await untilFetched()).toMatchObject({ state: "none", problem: { code: "speech-model-not-fetched" } });
    hub.breaks = false;
    await fetchModel();
    expect(await untilFetched()).toMatchObject({ state: "ready", problem: null });
    expect(requests.map(({ headers }) => headers.range)).toEqual([undefined, "bytes=3-"]);
  },
);

test("what an ended app has left is used", { tags: ["VOICE-3"] }, async () => {
  const { url, requests } = await startFakeHub(expectModel(Buffer.from("a model")));
  await changeSetting("voice.modelSource", url);
  mkdirSync(join(home, "speech"));
  const part = join(home, "speech", `${SPEECH_MODEL.file}.part`);
  // Everything was there, but not checked yet.
  writeFileSync(part, "a model");
  // The version before used another model.
  writeFileSync(join(home, "speech", "older.gguf"), "an older model");
  await fetchModel();
  expect(await untilFetched()).toMatchObject({ state: "ready" });
  expect(files()).toEqual([SPEECH_MODEL.file]);
  expect(requests).toEqual([]);
  // This can't be a part of it.
  await deleteModel();
  mkdirSync(join(home, "speech"));
  writeFileSync(part, "a longer model");
  await fetchModel();
  expect(await untilFetched()).toMatchObject({ state: "ready" });
});

test("fetching the model can be stopped", { tags: ["VOICE-3"] }, async () => {
  const { url } = await startFakeHub(expectModel(Buffer.from("a model")), { until: new Promise(() => {}) });
  await changeSetting("voice.modelSource", url);
  await fetchModel();
  await vi.waitFor(async () => expect((await speech()).model.loaded).toBe(3), PATIENCE_MS);
  await deleteModel();
  expect((await speech()).model).toMatchObject({ state: "none", problem: null });
  expect(files()).toEqual([]);
});

test("the address without the model is named", { tags: ["VOICE-4"] }, async () => {
  const { url } = await startFakeHub(expectModel(Buffer.from("a model")));
  const usual = SPEECH_MODEL.file;
  SPEECH_MODEL.file = "gone.gguf";
  await changeSetting("voice.modelSource", url);
  await fetchModel();
  const { repository, revision } = SPEECH_MODEL;
  const detail = `${url}/${repository}/resolve/${revision}/gone.gguf (404)`;
  SPEECH_MODEL.file = usual;
  expect(await untilFetched()).toMatchObject({ problem: { code: "speech-model-missing", detail } });
});

test("silence and noise don't become text", { tags: ["VOICE-6"] }, async () => {
  await useFake({ hears: "PLA RTPL SABR" });
  const sounds = {
    silence: () => 0,
    hum: (time: number) => 0.05 * Math.sin(2 * Math.PI * 50 * time),
    hiss: () => 0.02 * (Math.random() - 0.5),
    click: (time: number) => (time > 1 && time < 1.05 ? 0.8 : 0),
  };
  for (const [name, sound] of Object.entries(sounds)) {
    expect(await (await say(recording(sound))).json(), name).toBeNull();
  }
  expect(given()).toEqual([]);
  // A soft voice with a hum behind it is still a voice.
  const soft = (time: number) => 0.15 * voice(time) + 0.002 * Math.sin(2 * Math.PI * 50 * time);
  expect(await (await say(recording(soft))).json()).toMatchObject({ text: "PLA RTPL SABR" });
});

test("the model hears which language is spoken", { tags: ["VOICE-14"] }, async () => {
  await useFake({ hears: "Yes" });
  const languages = () => given().map(({ language }) => language);
  await say();
  await say(recording(voice), "?language=ja");
  await say(recording(voice), "?language=xx");
  expect(languages()).toEqual([undefined, "ja", undefined]);
  await changeSetting("voice.language", "en");
  await say(recording(voice), "?language=ja");
  expect(languages().at(-1)).toBe("en");
  expect(given().every(({ transcriptStyle }) => transcriptStyle === "clean")).toBe(true);
});

test("the reason is there when no text comes", { tags: ["VOICE-12"] }, async () => {
  const problem = async (sound?: Buffer<ArrayBuffer>) => (await (await say(sound)).json()).error;
  expect(await problem()).toMatchObject({ code: "speech-not-ready" });
  expect(await problem(Buffer.from("no sound"))).toMatchObject({ code: "bad-request" });

  await useFake({ hears: "", fails: "out of memory" });
  expect(await problem()).toMatchObject({ code: "speech-failed", detail: "out of memory" });
  await deleteModel();
  await useFake({ hears: "", crashes: true });
  expect(await problem()).toMatchObject({ code: "speech-failed", detail: "exit code 3" });
  // The next one gets a process that runs.
  expect(await problem()).toMatchObject({ code: "speech-failed", detail: "exit code 3" });
});

test("the library itself refuses a file that is no model", { tags: ["VOICE-12"] }, async () => {
  vi.stubEnv("TRANSCRIBE_BACKENDS", QUICK_BACKEND);
  const { url } = await startFakeHub(expectModel(Buffer.from("a model")));
  await changeSetting("voice", { transcribe: "here", modelSource: url });
  await fetchModel();
  await untilFetched();
  const { error } = await (await say()).json();
  expect(error).toMatchObject({ code: "speech-failed", detail: expect.stringContaining("loading model") });
});
