// Temporary: finds out what the microphone of the desktop app hears on a Mac.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "../../test/electron.ts";

const wav = join(mkdtempSync(join(tmpdir(), "wav-")), "microphone.wav");
const count = 2 * 16_000;
const sound = Buffer.alloc(44 + 2 * count);
sound.write("RIFF", 0);
sound.writeUInt32LE(36 + 2 * count, 4);
sound.write("WAVEfmt ", 8);
[16, 1, 16_000, 32_000].forEach((value, i) => (i === 1 ? sound.writeUInt32LE(0x10001, 20) : sound.writeUInt32LE(value, [16, 20, 24, 28][i]!)));
sound.writeUInt16LE(2, 32);
sound.writeUInt16LE(16, 34);
sound.write("data", 36);
sound.writeUInt32LE(2 * count, 40);
for (let at = 0; at < count; at++) sound.writeInt16LE(Math.round(9000 * Math.sin(at / 12)), 44 + 2 * at);
writeFileSync(wav, sound);
const pretend = ["--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`];
const variants: Record<string, string[]> = {
  "as in the test": pretend,
  "without sandbox": [...pretend, "--no-sandbox"],
  "beeps": pretend.slice(0, 1),
};
let port = 4801;
for (const [name, args] of Object.entries(variants)) {
  const home = mkdtempSync(join(tmpdir(), "home-"));
  writeFileSync(join(home, "config.json"), JSON.stringify({ port: port++, language: "en" }));
  const started = Date.now();
  const electron = await launch(home, { args });
  const window = await electron.firstWindow();
  console.log(name, "opened after", Date.now() - started);
  console.log(
    "  status",
    await electron.evaluate(({ systemPreferences }) => {
      const status = systemPreferences.getMediaAccessStatus?.("microphone");
      const answers = [false, true];
      systemPreferences.askForMediaAccess = async () => answers.shift()!;
      return status;
    }),
  );
  for (const step of ["refused", "allowed"]) {
    const heard = window.evaluate(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        const wave = new Float32Array(analyser.fftSize);
        let loudest = 0;
        for (let i = 0; i < 40; i++) {
          await new Promise((done) => setTimeout(done, 50));
          analyser.getFloatTimeDomainData(wave);
          loudest = Math.max(loudest, ...wave.map(Math.abs));
        }
        return `${stream.getAudioTracks()[0]!.label} ${context.state} ${loudest}`;
      } catch (error) {
        return String(error);
      }
    });
    const late = new Promise((done) => setTimeout(done, 15_000, "no answer after 15 s"));
    console.log(" ", step, await Promise.race([heard, late]));
  }
  await electron.close();
}
process.exit();
