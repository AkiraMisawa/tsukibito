// Temporary: how many characters a model gets wrong in recordings of people who read aloud.
import { execFileSync } from "node:child_process";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { TranscribeModel } from "transcribe-cpp";

const RATE = 16_000;
const GLOSSARY = ["PLA", "RTPL", "HPL", "SABR", "Vega", "Vanna", "Volga", "CVA", "DVA", "FVA", "XVA", "FRTB", "FRTB-IMA", "Expected Shortfall", "VaR", "Black-Scholes", "Theta", "Gamma", "Delta", "smile", "Product Control", "strike", "tenor", "swaption", "cap", "floor", "LIBOR", "TONA", "SOFR", "OIS", "Monte Carlo", "Cholesky", "Heston", "local volatility", "stochastic volatility", "calibration", "bootstrapping", "discount curve", "forward curve", "basis swap", "cross currency", "CSA", "ISDA", "SIMM", "Hull-White", "LMM", "Bermudan", "autocallable", "TARF", "PRDC", "convexity", "quanto", "Dupire", "PDE", "ADI", "backtesting", "risk factor", "NMRF", "RRAO", "DRC"];
const [repository, wanted, ...options] = process.argv.slice(2);

const read = (file) => {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", `${RATE}`, "-"], { maxBuffer: 1e9 });
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const loudest = samples.reduce((most, each) => Math.max(most, Math.abs(each)), 0.01);
  return samples.map((each) => (0.4 * each) / loudest);
};
const clips = JSON.parse(readFileSync("clips/clips.json", "utf8")).map((clip) => ({ ...clip, samples: read(clip.path) }));

const { siblings } = await (await fetch(`https://huggingface.co/api/models/${repository}?blobs=true`)).json();
for (const { rfilename, size } of siblings) if (rfilename.endsWith("gguf")) console.log("  ", rfilename, size);
const file = siblings.map(({ rfilename }) => rfilename).find((each) => new RegExp(wanted, "i").test(each));
if (!existsSync("model.gguf")) {
  const answer = await fetch(`https://huggingface.co/${repository}/resolve/main/${file}`);
  if (!answer.ok) throw new Error(`${answer.status} ${file}`);
  await pipeline(Readable.fromWeb(answer.body), createWriteStream("model.gguf"));
}
const model = await TranscribeModel.load("model.gguf");
console.log("#", repository, file, ["initial_prompt", "temperature_fallback", "long_form", "pnc", "itn", "vocabulary", "context_prompt", "instruct", "transcript_prefix", "transcript_style"].filter((each) => model.supports(each)).join(" "));
await model.transcribe(clips[0].samples, { language: "ja" });

const plain = (text) => text.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\p{Z}\s]/gu, "");
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
for (const option of options) {
  const given = { ...(option.includes("clean") && { transcriptStyle: "clean" }), ...(option.includes("glossary") && { vocabulary: GLOSSARY }), ...(option.includes("ja") && { language: "ja" }) };
  const sums = {};
  let [sound, spent] = [0, 0];
  for (const { name, text, set, samples } of clips) {
    const started = Date.now();
    let mark = "";
    const heard = await model.transcribe(samples, given).catch((error) => {
      mark = `STOPPED ${error.message} `;
      return error.partialResult ?? { text: "" };
    });
    spent += Date.now() - started;
    sound += samples.length / RATE;
    const [a, b] = [[...plain(text)], [...plain(heard.text)]];
    const off = Math.min(distance(a, b), a.length || Infinity);
    const sum = (sums[set] ??= { off: 0, all: 0, stopped: 0, languages: {} });
    if (text) { sum.off += off; sum.all += a.length; }
    if (mark) sum.stopped += 1;
    sum.languages[heard.language] = (sum.languages[heard.language] ?? 0) + 1;
    if (["terms", "mixed"].includes(set) || mark || off / a.length > 0.2) console.log(`    ${name} ${text ? `${Math.round((100 * off) / a.length)}%` : ""} ${mark}${heard.language}: ${heard.text}${text ? `\n        ${text}` : ""}`);
  }
  for (const [set, { off, all, stopped, languages }] of Object.entries(sums)) {
    console.log(`RESULT ${file} ${option} ${set}: ${all ? ((100 * off) / all).toFixed(1) : "-"}% wrong of ${all}, ${stopped} stopped, ${JSON.stringify(languages)}`);
  }
  console.log(`RESULT ${file} ${option}: ${(spent / 1000 / sound).toFixed(2)} s for a second of speech`);
}
process.exit(0);
