// Temporary: the app's own code with the real model.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { TranscribeModel } from "transcribe-cpp";
import { configSchema } from "../../shared/config.ts";
import { putRight } from "../../server/glossary.ts";
import { readSound } from "../../server/sound.ts";
import { Speech } from "../../server/speech.ts";
import { SPEECH_MODEL } from "../../server/speechModel.ts";

const home = mkdtempSync(join(tmpdir(), "voice-"));
const config = configSchema.parse({ voice: { transcribe: "here" } });
const speech = new Speech(home, () => config as never);
let started = Date.now();
speech.fetchModel();
while (speech.view().model.state === "loading") await sleep(500);
console.log("fetched", JSON.stringify(speech.view()), Date.now() - started, "ms");
const names = ["swaption", "Vega", "Volga", "Black-Scholes", "Expected Shortfall", "risk factor", "Hull-White", "Bermudan", "Monte Carlo"];
const terms = names.map((write) => ({ write, heard: [], origin: "found" as const, sources: [] }));
const clips = readdirSync("clips").filter((name) => name.endsWith("wav")).sort();
for (const clip of clips) {
  started = Date.now();
  const bytes = new Uint8Array(readFileSync(join("clips", clip)));
  const heard = await speech.transcribe(bytes, [], "ja");
  console.log(clip, Date.now() - started, "ms", process.memoryUsage().rss >> 20, "MB\n  ", heard, "\n  ", heard && putRight(heard, terms).text);
}
await speech.stop();
const model = await TranscribeModel.load(join(home, "speech", SPEECH_MODEL.file));
console.log("backend", model.backend);
for (const clip of clips.filter((name) => /-[04]\.wav/.test(name))) {
  const samples = readSound(new Uint8Array(readFileSync(join("clips", clip))));
  const { text } = await model.transcribe(samples, { language: "ja", transcriptStyle: "verbatim" });
  console.log(clip, "verbatim\n  ", text);
}
process.exit(0);
