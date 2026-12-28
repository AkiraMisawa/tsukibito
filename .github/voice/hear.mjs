// Temporary: how many characters a model gets wrong in the recordings.
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { TranscribeModel } from "transcribe-cpp";

const RATE = 16_000;
const [source, sets, ...options] = process.argv.slice(2);
const [repository, file] = source.split(":");
const GLOSSARY = ["PLA", "RTPL", "HPL", "SABR", "Vega", "Vanna", "Volga", "CVA", "DVA", "FVA", "XVA", "FRTB", "FRTB-IMA", "Expected Shortfall", "VaR", "Black-Scholes", "Theta", "Gamma", "Delta", "smile", "Product Control", "strike", "tenor", "swaption", "cap", "floor", "LIBOR", "TONA", "SOFR", "OIS", "Monte Carlo", "Cholesky", "Heston", "local volatility", "stochastic volatility", "calibration", "bootstrapping", "discount curve", "forward curve", "basis swap", "cross currency", "CSA", "ISDA", "SIMM", "Hull-White", "LMM", "Bermudan", "autocallable", "TARF", "PRDC", "convexity", "quanto", "Dupire", "PDE", "ADI", "backtesting", "risk factor", "NMRF", "RRAO", "DRC"];
const parts = JSON.parse(readFileSync("out/parts.json", "utf8"));

const path = file.replaceAll("/", "_");
if (!existsSync(path)) {
  const answer = await fetch(`https://huggingface.co/${repository}/resolve/main/${file}`);
  if (!answer.ok) throw new Error(`${answer.status} ${repository} ${file}`);
  await pipeline(Readable.fromWeb(answer.body), createWriteStream(path));
}
const model = await TranscribeModel.load(path);
console.log("#", source, ["vocabulary", "context_prompt", "initial_prompt"].filter((each) => model.supports(each)).join(" "));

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
  const given = { ...(option.includes("glossary") && { vocabulary: GLOSSARY }), ...(option.includes("ja") && { language: "ja" }) };
  for (const set of sets.split(",")) {
    const bytes = readFileSync(`out/${set}.f32`);
    const sound = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    let [wrong, all, languages] = [0, 0, {}];
    const lines = [];
    const started = Date.now();
    for (const { name, text, start, end } of parts) {
      const heard = await model.transcribe(sound.slice((start - 0.4) * RATE, (end + 0.6) * RATE), given);
      languages[heard.language] = (languages[heard.language] ?? 0) + 1;
      if (!text) { lines.push(`    ${name}: ${heard.text}`); continue; }
      const [a, b] = [[...plain(text)], [...plain(heard.text)]];
      const off = distance(a, b);
      wrong += off;
      all += a.length;
      if (off / a.length > 0.25) lines.push(`    ${name} ${(100 * off / a.length).toFixed(0)}%: ${heard.text}\n      ${text}`);
    }
    console.log(`${option.padEnd(12)} ${set.padEnd(11)} ${(100 * wrong / all).toFixed(1)}% wrong, ${((Date.now() - started) / 1000).toFixed(0)} s ${JSON.stringify(languages)}`);
    console.log(lines.join("\n"));
  }
}
process.exit(0);
