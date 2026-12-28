// Temporary: records Japanese speech through Chrome, with and without its filters for calls.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright-core";

const RATE = 16_000;
const COUNT = 18;
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
const pcmOf = (file) => {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", `${RATE}`, "-"], { maxBuffer: 1e9 });
  return new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
};
const rows = readFileSync("fleurs/test.tsv", "utf8").trim().split("\n").map((line) => line.split("\t"));
const seen = new Set();
const parts = [];
for (const [id, file, raw] of rows) {
  if (seen.has(id) || parts.length === COUNT) continue;
  seen.add(id);
  parts.push({ name: `fleurs-${id}`, text: raw, pcm: pcmOf(`fleurs/test/${file}`) });
}
for (const file of readdirSync("speech").sort()) parts.push({ name: file, text: "", pcm: pcmOf(`speech/${file}`) });

const gap = RATE;
const total = parts.reduce((sum, { pcm }) => sum + pcm.length + gap, gap);
const all = new Int16Array(total);
let at = gap;
const list = parts.map(({ name, text, pcm }) => {
  const loudest = pcm.reduce((most, each) => Math.max(most, Math.abs(each)), 1);
  for (let i = 0; i < pcm.length; i++) all[at + i] = (pcm[i] / loudest) * 12_000;
  const part = { name, text, start: at / RATE, end: (at + pcm.length) / RATE };
  at += pcm.length + gap;
  return part;
});
mkdirSync("out", { recursive: true });
writeFileSync("out/parts.json", JSON.stringify(list));
writeFileSync("all.raw", Buffer.from(all.buffer));
const raw = ["-f", "s16le", "-ar", `${RATE}`, "-ac", "1", "-i", "all.raw"];
ffmpeg(...raw, "-ar", "48000", "near.wav");
// Across the room: echoes, a fan and little volume
ffmpeg(...raw, "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.02:sample_rate=16000:seed=1", "-filter_complex",
  "[0]volume=0.35,aecho=0.8:0.8:19|37|61|97:0.5|0.4|0.3|0.2[a];[a][1]amix=inputs=2:duration=first:normalize=0", "-ar", "48000", "far.wav");
const seconds = total / RATE;
console.log(parts.length, "parts,", seconds, "s");

const server = createServer((_, response) => response.setHeader("content-type", "text/html").end("<p>x")).listen(4399, "127.0.0.1");
const FILTERS = {
  call: true,
  plain: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  gain: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
};
async function record(place, kind) {
  const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${process.cwd()}/${place}.wav%noloop`] });
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  await page.goto("http://localhost:4399");
  const samples = await page.evaluate(async ([audio, ms, rate]) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    recorder.start();
    await new Promise((done) => setTimeout(done, ms));
    await new Promise((done) => { recorder.onstop = done; recorder.stop(); });
    const sound = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await new Blob(chunks).arrayBuffer());
    const bytes = new Uint8Array(sound.getChannelData(0).buffer);
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { text: btoa(text), settings: JSON.stringify(stream.getAudioTracks()[0].getSettings()) };
  }, [FILTERS[kind], seconds * 1000, RATE]);
  const name = `${place}-${kind}`;
  const bytes = Buffer.from(samples.text, "base64");
  writeFileSync(`out/${name}.f32`, bytes);
  console.log(name, bytes.length / 4 / RATE, "s", samples.settings);
  await browser.close();
}
for (const place of ["near", "far"]) {
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", `${place}.wav`, "-f", "f32le", "-ac", "1", "-ar", `${RATE}`, "-"], { maxBuffer: 1e9 });
  writeFileSync(`out/${place}-file.f32`, pcm);
}
await Promise.all(["near", "far"].flatMap((place) => Object.keys(FILTERS).map((kind) => record(place, kind))));
server.close();
