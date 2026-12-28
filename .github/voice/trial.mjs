// Temporary: tries models for speech on the runners. Removed before the pull request is ready.
import { createWriteStream, readdirSync, readFileSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { TranscribeModel, getAvailableBackendsAsync } from "transcribe-cpp";

const terms = ["PLA", "RTPL", "HPL", "SABR", "Vega", "Vanna", "Volga", "CVA", "FRTB", "FRTB-IMA", "Expected Shortfall", "VaR", "Black-Scholes", "Theta", "smile", "Product Control", "strike", "tenor", "swaption", "LIBOR", "TONA", "SOFR", "Monte Carlo", "Cholesky"];
const pcmOf = (file) => {
  const wav = readFileSync(file);
  const at = wav.indexOf("data") + 8;
  return new Float32Array(wav.buffer.slice(wav.byteOffset + at, wav.byteOffset + at + ((wav.length - at) & ~3)));
};
const mb = (bytes) => `${Math.round(bytes / 1e6)} MB`;
console.log(process.versions.electron ? `Electron ${process.versions.electron}` : `Node ${process.version}`);
console.log((await getAvailableBackendsAsync()).map((each) => `${each.name} ${each.kind} ${each.description}`));

for (const name of process.argv.slice(2)) {
  const [repository, file] = name.split(":");
  const about = await (await fetch(`https://huggingface.co/api/models/${repository}?blobs=true`)).json();
  console.log("\n#", repository, about.sha, about.cardData?.license);
  for (const { rfilename, size, lfs } of about.siblings ?? []) if (rfilename.endsWith(".gguf")) console.log("  ", rfilename, size, lfs?.sha256);
  const path = file.replaceAll("/", "_");
  if (!statSync(path, { throwIfNoEntry: false })) {
    const started = Date.now();
    const answer = await fetch(`https://huggingface.co/${repository}/resolve/${about.sha}/${file}`);
    console.log(answer.status, answer.headers.get("content-length"), new URL(answer.url).host);
    await pipeline(Readable.fromWeb(answer.body), createWriteStream(path));
    console.log("fetched in", Date.now() - started, "ms");
  }
  let started = Date.now();
  const model = await TranscribeModel.load(path);
  console.log("loaded in", Date.now() - started, "ms on", model.device?.name, ["vocabulary", "context_prompt", "initial_prompt", "cancellation"].filter((each) => model.supports(each)), "longest", model.capabilities.maxAudioMs);
  const run = async (label, pcm, options) => {
    started = Date.now();
    const { text, language } = await model.transcribe(pcm, options);
    console.log(`  ${label} (${(pcm.length / 16000).toFixed(1)} s in ${Date.now() - started} ms, ${language}): ${text}`);
  };
  for (const wav of readdirSync("speech").sort()) {
    const pcm = pcmOf(`speech/${wav}`);
    await run(`${wav} plain   `, pcm, {});
    await run(`${wav} glossary`, pcm, { vocabulary: terms });
    if (/^1/.test(wav)) await run(`${wav} glossary, ja`, pcm, { vocabulary: terms, language: "ja" });
  }
  await run("silence, glossary", new Float32Array(48000), { vocabulary: terms });
  await run("noise, glossary", Float32Array.from({ length: 48000 }, () => (Math.random() - 0.5) * 0.004), { vocabulary: terms });
  console.log("  memory", mb(process.memoryUsage().rss));
  model.dispose();
}
process.exit(0);
