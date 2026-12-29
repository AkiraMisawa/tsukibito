// Records, discards and records again, and says when the sound begins with different ways to listen.
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const RATE = 16_000;
const wav = Buffer.alloc(44 + 4 * RATE);
wav.write("RIFF", 0); wav.writeUInt32LE(36 + 4 * RATE, 4); wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(2 * RATE, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write("data", 36); wav.writeUInt32LE(4 * RATE, 40);
for (let at = 0; at < 2 * RATE; at++) {
  const time = at / RATE;
  const tone = Math.sin(2 * Math.PI * 150 * time) + Math.sin(2 * Math.PI * 300 * time) / 2;
  wav.writeInt16LE(Math.round(0.2 * tone * Math.max(0, Math.sin(2 * Math.PI * 3 * time)) * 0x7fff), 44 + 2 * at);
}
const microphone = join(tmpdir(), "probe.wav");
writeFileSync(microphone, wav);

const worklet = `registerProcessor("listener", class extends AudioWorkletProcessor {
  frame = new Float32Array(Math.round(sampleRate * 0.02)); length = 0;
  process([[samples = []] = []]) {
    for (const sample of samples) {
      this.frame[this.length++] = sample;
      if (this.length === this.frame.length) { this.port.postMessage(this.frame); this.length = 0; }
    }
    return true;
  }
});`;
const server = createServer((request, response) => {
  const isWorklet = request.url === "/listener.js";
  response.setHeader("content-type", isWorklet ? "text/javascript" : "text/html");
  response.end(isWorklet ? worklet : "<!doctype html><button>Speak</button>");
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  channel: "chrome",
  executablePath: process.env.CHROME_PATH,
  args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${microphone}`],
});
console.log("Chrome", browser.version(), process.platform);

async function cycle({ sink, watch }) {
  const page = await browser.newPage();
  await page.context().grantPermissions(["microphone"]);
  await page.goto(url);
  await page.getByRole("button").click();
  const result = await page.evaluate(async ({ sink, watch }) => {
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    async function record(longest) {
      const begin = performance.now();
      const since = () => Math.round(performance.now() - begin);
      const says = {};
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
      });
      says.stream = since();
      const [track] = stream.getAudioTracks();
      if (watch) {
        const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
        void (async () => {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            const data = new Float32Array(value.numberOfFrames);
            value.copyTo(data, { planeIndex: 0, format: "f32-planar" });
            value.close();
            says.trackFirst ??= since();
            says.trackFrames = (says.trackFrames ?? 0) + 1;
            if (data.some((sample) => sample !== 0)) says.trackSound ??= since();
          }
        })();
      }
      const context = new AudioContext(sink ? { sinkId: { type: "none" } } : {});
      void context.resume().then(() => (says.running = since()));
      await context.audioWorklet.addModule("/listener.js");
      const listener = new AudioWorkletNode(context, "listener", {
        numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit",
      });
      Object.assign(says, { frames: 0, loud: 0 });
      const sound = Promise.withResolvers();
      listener.port.onmessage = ({ data }) => {
        says.first ??= since();
        says.frames++;
        if (data.some((sample) => Math.abs(sample) > 0.006)) says.loud++;
        if (data.some((sample) => sample !== 0)) {
          says.sound ??= since();
          sound.resolve();
        }
      };
      context.createMediaStreamSource(stream).connect(listener);
      says.connected = since();
      await Promise.race([sound.promise, sleep(longest)]);
      return {
        says,
        discard() {
          Object.assign(says, { state: context.state, time: Math.round(context.currentTime * 1000), muted: track.muted, ready: track.readyState, rate: context.sampleRate, end: since() });
          track.stop();
          void context.close();
          return says;
        },
      };
    }
    const first = (await record(10_000)).discard();
    const again = await record(10_000);
    await sleep(1200);
    return { first, again: again.discard() };
  }, { sink, watch });
  await page.close();
  return result;
}

const ways = [{ sink: false }, { sink: true }, { sink: false, watch: true }, { sink: true, watch: true }];
for (let round = 0; round < Number(process.argv[2] ?? 12); round++) {
  for (const way of ways) {
    const { first, again } = await cycle(way);
    console.log(JSON.stringify(way), "\n  first", JSON.stringify(first), "\n  again", JSON.stringify(again));
  }
}
await browser.close();
server.close();
