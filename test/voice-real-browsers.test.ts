// Runs the app in a real browser through WebDriver: BROWSER=safari|firefox|chrome DRIVER=<port>
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import type { Server } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { serve } from "@hono/node-server";
import { expect, onTestFinished, test, vi } from "vitest";
import type { SpeechView } from "../shared/speech.ts";
import { app, changeSetting, get, post } from "./harness.ts";
import { fakeSpeechModel, startFakeHub } from "./speech.ts";

const { BROWSER = "chrome", DRIVER } = process.env;
const wanted = {
  safari: { browserName: "safari" },
  firefox: { browserName: "firefox", "moz:firefoxOptions": { args: ["-headless"], prefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true } } },
  chrome: { browserName: "chrome", "goog:chromeOptions": { args: ["--headless=new", "--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } },
}[BROWSER];

async function call(method: string, path: string, body?: object) {
  const response = await fetch(`http://localhost:${DRIVER}${path}`, { method, headers: { "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
  const { value } = (await response.json()) as { value: any };
  if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value).slice(0, 300)}`);
  return value;
}

async function openIn(hears: string | string[]) {
  const { url } = await startFakeHub(fakeSpeechModel({ hears }));
  await changeSetting("voice", { transcribe: "here", modelSource: url });
  await post("/api/speech/model", {});
  await vi.waitFor(async () => expect((await get<SpeechView>("/api/speech")).model.state).toBe("ready"), 30_000);
  const server = serve({ fetch: (request) => app.fetch(request), hostname: "127.0.0.1", port: 0 }) as Server;
  await once(server, "listening");
  const { sessionId } = await call("POST", "/session", { capabilities: { alwaysMatch: wanted } });
  const session = `/session/${sessionId}`;
  onTestFinished(async () => {
    await call("DELETE", session);
    server.closeAllConnections();
    server.close();
  });
  await call("POST", `${session}/url`, { url: `http://localhost:${(server.address() as AddressInfo).port}/` });
  const run = (script: string) => call("POST", `${session}/execute/sync`, { script, args: [] });
  const press = async (name: string) => {
    const xpath = `//button[@aria-label="${name}" or normalize-space()="${name}"]`;
    const [element] = Object.values(await call("POST", `${session}/element`, { using: "xpath", value: xpath })) as string[];
    await call("POST", `${session}/element/${element}/click`, {});
  };
  const key = (value: string) => call("POST", `${session}/actions`, { actions: [{ type: "key", id: "keys", actions: [{ type: "keyDown", value }, { type: "keyUp", value }] }] });
  await vi.waitFor(() => run("if (!document.querySelector('button[aria-label=Speak]')) throw 1"), 20_000);
  if (process.env.FILES) await run("delete window.MediaStreamTrackProcessor");
  await run(`
    window.contexts = []; window.trace = []; window.volumes = [];
    const Real = window.AudioContext;
    window.AudioContext = class extends Real { constructor(...given) { super(...given); contexts.push(this); } };
    const read = AnalyserNode.prototype.getFloatTimeDomainData;
    AnalyserNode.prototype.getFloatTimeDomainData = function (samples) {
      read.call(this, samples);
      volumes.push(Math.round(1000 * Math.sqrt(samples.slice(-960).reduce((sum, each) => sum + each * each, 0) / 960)));
    };
    setInterval(() => trace.push([performance.now(), ...contexts.slice(-2).map((each) => (each.state === "running" ? "" : each.state) + each.currentTime.toFixed(2))].map((each) => typeof each === "number" ? Math.round(each) : each).join(" ")), 250);
    window.sent = []; window.sounds = []; window.failed = [];
    addEventListener("unhandledrejection", ({ reason }) => failed.push(String(reason)));
    addEventListener("error", ({ message }) => failed.push(message));
    const real = window.fetch;
    window.fetch = (input, init) => {
      if (String(input?.url ?? input).includes("/api/speech?")) {
        sent.push((init?.body?.size ?? 0) / 32000);
        const at = sounds.push("") - 1;
        void init.body.arrayBuffer().then((file) => {
          const samples = new Int16Array(file.slice(44));
          const volumes = Array.from({ length: Math.floor(samples.length / 800) }, (_, part) => Math.round(Math.sqrt(samples.subarray(part * 800, part * 800 + 800).reduce((sum, each) => sum + each * each, 0) / 800) / 32.768));
          sounds[at] = volumes.join(" ");
        });
      }
      return real(input, init);
    };`);
  return {
    run, press, key,
    text: () => run("return document.querySelector('textarea').value") as Promise<string>,
    sent: () => run("return window.sent") as Promise<number[]>,
    trace: async () => console.log("TRACE", await run("return trace.splice(0).join(' | ')"), "SOUNDS", await run("return sounds.join(' | ')"), "VOLUMES", await run("return volumes.splice(0).join(' ')")),
    failed: () => run("return window.failed") as Promise<string[]>,
    notes: () => run("return [...document.querySelectorAll('.voice-notes, .voice-bar')].map((each) => each.innerText).join(' | ')") as Promise<string>,
    clock: async (seconds: number) => vi.waitFor(async () => {
      const [minutes, rest] = ((await run("return document.querySelector('.voice-bar time')?.innerText ?? '0:00'")) as string).split(":").map(Number);
      expect(minutes! * 60 + rest!).toBeGreaterThanOrEqual(seconds);
    }, { timeout: (seconds + 10) * 1000, interval: 100 }),
  };
}

/** Somebody who speaks for a second and pauses for another one */
const SPEAKER = `
  const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (given) => {
    const before = await ask(given);
    const context = new AudioContext();
    const [voice, volume, target] = [new OscillatorNode(context, { type: "sawtooth", frequency: 150 }), new GainNode(context, { gain: 0 }), new MediaStreamAudioDestinationNode(context)];
    voice.connect(volume).connect(target);
    voice.start();
    for (let at = 0; at < 100; at += 2) for (let part = 0; part < 5; part++) {
      volume.gain.setValueAtTime(0.3, context.currentTime + at + part / 5);
      volume.gain.setValueAtTime(0, context.currentTime + at + part / 5 + 0.12);
    }
    await context.resume();
    const [track] = target.stream.getTracks();
    const stop = track.stop.bind(track);
    track.stop = () => { stop(); before.getTracks().forEach((each) => each.stop()); if (context.state !== "closed") void context.close(); };
    return target.stream;
  };`;

test("text comes at a pause", { tags: ["VOICE-16"], timeout: 90_000 }, async () => {
  const { run, press, text, sent, clock, notes, failed, trace } = await openIn(["The PLA is red.", "Check the limit."]);
  console.log(await run("return navigator.userAgent + ' processor: ' + ('MediaStreamTrackProcessor' in window)"));
  await run(SPEAKER);
  await press("Speak");
  await clock(12);
  console.log("at 12 s:", await text(), await notes());
  await press("Make text");
  await vi.waitFor(async () => expect(await text()).toBe("The PLA is red. Check the limit."), 20_000).catch(() => {});
  console.log("RESULT", BROWSER, JSON.stringify({ text: await text(), sent: await sent(), notes: await notes(), failed: await failed() }));
  await trace();
  expect(await text()).toBe("The PLA is red. Check the limit.");
  expect((await sent()).reduce((sum, each) => sum + each, 0)).toBeGreaterThan(10);
  expect(await failed()).toEqual([]);
});

test.for(["pretended", "own"])("a recording is complete right after another one, %s", { tags: ["VOICE-1"], timeout: 150_000 }, async (microphone) => {
  const { run, press, key, text, sent, clock, failed, notes, trace } = await openIn("Right.");
  if (microphone === "pretended") await run(SPEAKER);
  const lengths: number[] = [];
  for (let round = 1; round <= 10; round++) {
    await press("Speak");
    await clock(0);
    await vi.waitFor(async () => expect(await run("return !!document.querySelector('.voice-bar time')")).toBe(true), 10_000);
    await key("\uE00C");
    await vi.waitFor(async () => expect(await run("return !!document.querySelector('.voice-bar')")).toBe(false), 10_000);
    await press("Speak");
    await clock(2);
    await run("const until = performance.now() + 700; while (performance.now() < until);");
    await press("Make text");
    await vi.waitFor(async () => expect((await sent()).length).toBe(round), 10_000);
    // A steady tone, as in Firefox, is no voice.
    if (microphone === "pretended") await vi.waitFor(async () => expect((await text()).match(/Right/g)?.length).toBe(round), 10_000).catch(() => {});
    else await sleep(1000);
    lengths.push((await sent()).at(-1)!);
    if (lengths.at(-1)! < 2.6 || round === 10) await trace();
    else await run("trace.length = volumes.length = 0");
  }
  console.log("RESULT", BROWSER, microphone, JSON.stringify({ lengths, text: await text(), notes: await notes(), failed: await failed() }));
  expect(Math.min(...lengths)).toBeGreaterThan(2.6);
  expect(await failed()).toEqual([]);
});

test("the microphone of the browser itself", { tags: ["VOICE-1"], timeout: 60_000 }, async () => {
  const { press, text, sent, clock, notes, failed } = await openIn("Right.");
  await press("Speak");
  await clock(3);
  console.log("while recording:", await notes());
  await press("Make text");
  await vi.waitFor(async () => expect((await sent()).length).toBe(1), 10_000);
  await sleep(1500);
  console.log("RESULT", BROWSER, JSON.stringify({ sent: await sent(), text: await text(), notes: await notes(), failed: await failed() }));
  expect((await sent())[0]).toBeGreaterThan(2.9);
});
