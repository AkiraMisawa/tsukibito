// How much of the sound arrives in Safari and Firefox with different ways to record. Speaks WebDriver, needs no packages.
// node browsers.mjs <safari|firefox|chrome> <port of the driver> [rounds]
import { createServer } from "node:http";

const [, , browser, port, rounds = "8"] = process.argv;
const driver = `http://localhost:${port}`;

const worklet = `registerProcessor("listener", class extends AudioWorkletProcessor {
  frame = new Float32Array(Math.round(sampleRate * 0.02)); length = 0;
  constructor() { super(); this.port.onmessage = () => this.port.postMessage("end"); }
  process([[samples = []] = []]) {
    for (const sample of samples) {
      this.frame[this.length++] = sample;
      if (this.length === this.frame.length) { this.port.postMessage(this.frame); this.length = 0; }
    }
    return true;
  }
});`;

const page = `<!doctype html><button>Speak</button><script type="module">
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const atMost = (ms, promise) => Promise.race([promise, sleep(ms).then(() => "too late")]);
const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };
let kept;
async function contextFor(way) {
  if (way === "kept" && kept) { await atMost(3000, kept.resume()); return kept; }
  const context = new AudioContext();
  await context.audioWorklet.addModule("/listener.js");
  if (way === "kept") kept = context;
  return context;
}
async function withWorklet(way) {
  const begin = performance.now();
  const says = {};
  const stream = await navigator.mediaDevices.getUserMedia({ audio });
  says.stream = Math.round(performance.now() - begin);
  const context = await contextFor(way);
  const listener = new AudioWorkletNode(context, "listener", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
  const frames = [];
  let first;
  const sound = Promise.withResolvers();
  const end = Promise.withResolvers();
  listener.port.onmessage = ({ data }) => {
    if (data === "end") return end.resolve();
    says.first ??= Math.round(performance.now() - begin);
    if (first === undefined && data.some((sample) => sample !== 0)) { first = performance.now(); says.sound = Math.round(first - begin); sound.resolve(); }
    if (first !== undefined) frames.push(data);
  };
  const source = context.createMediaStreamSource(stream);
  source.connect(listener);
  says.shown = await atMost(3000, sound.promise) ?? "sound";
  return {
    async finish() {
      const wanted = performance.now() - first;
      listener.port.postMessage("end");
      says.end = await atMost(1000, end.promise) ?? "all";
      stream.getTracks().forEach((track) => track.stop());
      source.disconnect();
      if (way === "kept") void context.suspend(); else void context.close();
      let gaps = 0, run = 0;
      for (const frame of frames) for (const sample of frame) { run = sample === 0 ? run + 1 : 0; if (run === 64) gaps += 64; else if (run > 64) gaps++; }
      return { ...says, wanted: Math.round(wanted), got: frames.length * 20, silent: Math.round(gaps / context.sampleRate * 1000), rate: context.sampleRate, state: context.state };
    },
  };
}
async function withRecorder() {
  const begin = performance.now();
  const stream = await navigator.mediaDevices.getUserMedia({ audio });
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const started = new Promise((done) => (recorder.onstart = done));
  recorder.start();
  await started;
  const first = performance.now();
  return {
    async finish() {
      const wanted = performance.now() - first;
      const over = new Promise((done) => (recorder.onstop = done));
      recorder.stop();
      await over;
      stream.getTracks().forEach((track) => track.stop());
      const sound = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await new Blob(chunks).arrayBuffer());
      return { shown: Math.round(first - begin), wanted: Math.round(wanted), got: Math.round(sound.duration * 1000), type: recorder.mimeType };
    },
  };
}
const record = (way) => (way === "recorder" ? withRecorder() : withWorklet(way));
async function cycle(way, busy) {
  const first = await record(way);
  await first.finish();
  const again = await record(way);
  await sleep(1000);
  if (busy) { const until = performance.now() + 1500; while (performance.now() < until); }
  return again.finish();
}
document.querySelector("button").onclick = async () => {
  window.lines = [];
  window.isOver = false;
  try {
    window.lines.push({ agent: navigator.userAgent, secure: isSecureContext, devices: (await navigator.mediaDevices?.enumerateDevices())?.length, processor: "MediaStreamTrackProcessor" in window });
    for (let round = 0; round < ${Number(rounds)}; round++)
      for (const way of ["new", "kept", "recorder"])
        for (const busy of [false, true])
          window.lines.push({ way, busy, ...await cycle(way, busy).catch((error) => ({ error: String(error) })) });
  } catch (error) { window.lines.push({ error: String(error) }); }
  window.isOver = true;
};
</script>`;

const server = createServer((request, response) => {
  const isWorklet = request.url === "/listener.js";
  response.setHeader("content-type", isWorklet ? "text/javascript" : "text/html");
  response.end(isWorklet ? worklet : page);
});
await new Promise((done) => server.listen(0, "localhost", done));

async function call(method, path, body) {
  const response = await fetch(driver + path, { method, headers: { "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }) });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(value).slice(0, 400)}`);
  return value;
}
const wanted = {
  safari: { browserName: "safari" },
  firefox: { browserName: "firefox", "moz:firefoxOptions": { args: ["-headless"], prefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true } } },
  chrome: { browserName: "chrome", "goog:chromeOptions": { args: ["--headless=new", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } },
}[browser];
const { sessionId } = await call("POST", "/session", { capabilities: { alwaysMatch: wanted } });
const session = `/session/${sessionId}`;
let shown = 0;
try {
  await call("POST", `${session}/url`, { url: `http://localhost:${server.address().port}/` });
  const button = Object.values(await call("POST", `${session}/element`, { using: "css selector", value: "button" }))[0];
  await call("POST", `${session}/element/${button}/click`, {});
  const longest = Date.now() + 6 * 60_000;
  for (;;) {
    const { lines, isOver } = await call("POST", `${session}/execute/sync`, { script: "return { lines: window.lines ?? [], isOver: window.isOver }", args: [] });
    for (const line of lines.slice(shown)) console.log(JSON.stringify(line));
    shown = lines.length;
    if (isOver || Date.now() > longest) break;
    await new Promise((done) => setTimeout(done, 1000));
  }
} finally {
  await call("DELETE", session);
  server.close();
}
