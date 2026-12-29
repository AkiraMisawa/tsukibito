import { readFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import type { Term } from "../shared/glossary.ts";
import type { Spoken } from "../shared/speech.ts";
import { findBySound } from "../server/sounds.ts";
import { termsIn } from "../server/terms.ts";
import { findCorrections } from "../web/correction.ts";
import { addExpert, write } from "./folders.ts";
import { app, changeSetting, get, home, ORIGIN, post } from "./harness.ts";
import { JAPANESE_SPEECH } from "./multilingual.ts";
import { recording, voice } from "./speech.ts";

const glossary = () => get<Term[]>("/api/glossary");
const writes = async () => (await glossary()).map(({ write }) => write);
const add = (write: string, heard: string[] = [], origin = "own") => post("/api/glossary", { write, heard, origin });
const remove = (write: string) =>
  app.request(`${ORIGIN}/api/glossary`, { method: "DELETE", body: JSON.stringify({ write }) });
const file = () => readFileSync(join(home, "glossary.json"), "utf8");

/** Pretends to be Azure OpenAI and always hears the same. */
async function useAzure(answer: object | string, status = 200) {
  const requests: { url: string; key: unknown; form: FormData }[] = [];
  const server = createServer(async (request, response) => {
    const { url, headers } = request;
    const body = Buffer.concat(await request.toArray());
    const form = await new Response(body, { headers: { "content-type": headers["content-type"]! } }).formData();
    requests.push({ url: url!, key: headers["api-key"], form });
    response.writeHead(status).end(typeof answer === "string" ? answer : JSON.stringify(answer));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  await changeSetting("azure.baseUrl", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  await changeSetting("voice.transcribe", "azure");
  return requests;
}

const say = async (about = "") => {
  const response = await app.request(`${ORIGIN}/api/speech${about}`, { method: "POST", body: recording(voice) });
  return response.json() as Promise<Spoken & { error: object }>;
};

test("technical terms are found in texts without a model", { tags: ["VOICE-8"] }, () => {
  expect(termsIn("The Vega of the smile broke the FRTB-IMA limit. Check P&L and VaR with Kim Lee.")).toEqual([
    "Vega", "FRTB-IMA", "P&L", "VaR", "Kim Lee",
  ]);
  // Nobody says names in code, addresses and paths. Headings begin most words with a capital.
  const technical = [
    "# How To Read The Results",
    "See https://wiki.example.com/PLA/Start, `RTPL_TABLE`, results/PLA.csv, PLA_DESK and Kim@Example.com.",
    "```sql",
    "SELECT DESK FROM RESULTS",
    "```",
    "| Desk | Limit |",
  ];
  expect(termsIn(technical.join("\n"))).toEqual([]);
  expect(termsIn(JAPANESE_SPEECH.notes)).toEqual(["Vega", "Expected Shortfall", "PLA", "swaption"]);
});

test("a term in katakana is written as in the glossary", { tags: ["VOICE-15"] }, async () => {
  const { said, together, others } = JAPANESE_SPEECH;
  const terms = [...Object.keys(said), "local volatility", "scale", "SOFR", "Q3 plan"];
  for (const [term, word] of Object.entries(said)) expect(findBySound(word, terms), term).toEqual(new Map([[word, term]]));
  for (const [word, right] of Object.entries(together)) expect(findBySound(word, terms)).toEqual(new Map([[word, right]]));
  for (const word of others) expect(findBySound(word, terms), word).toEqual(new Map());

  // Nobody can tell from its letters how an abbreviation sounds, but from a mistake that was taught.
  const { sabr, likeSabr, unlikeSabr } = JAPANESE_SPEECH;
  expect(findBySound(sabr, ["SABR"])).toEqual(new Map());
  const taught = [[sabr, "SABR"], ["saver", "SABR"]] as const;
  for (const word of likeSabr) expect(findBySound(word, ["SABR"], [...taught]), word).toEqual(new Map([[word, "SABR"]]));
  expect(findBySound(`${unlikeSabr} savior`, ["SABR"], [...taught])).toEqual(new Map());
});

test("the glossary has the terms of experts and projects", { tags: ["VOICE-8", "VOICE-11"] }, async () => {
  const folder = addExpert("pla", "PLA watch");
  write("experts/pla/knowledge/smile.md", `${JAPANESE_SPEECH.notes}\nPLA again. The password: Xk9PLMq72z`);
  await post("/api/projects", { name: "Migration", goal: "Move the FRTB runs" });
  write("projects/migration/memory/notes.md", "The FRTB runs need the PLA files.");
  expect(folder).toContain("pla");

  const terms = await glossary();
  const pla = { write: "PLA", heard: [], origin: "found" };
  expect(terms[0]).toMatchObject({ ...pla, sources: [{ kind: "expert", name: "PLA watch" }, { kind: "project", name: "Migration" }] });
  expect(terms.map(({ write }) => write)).toEqual(expect.arrayContaining(["FRTB", "Vega", "Expected Shortfall"]));
  expect(JSON.stringify(terms)).not.toContain("Xk9");
});

test("terms can be added, corrected and removed", { tags: ["VOICE-8", "VOICE-11"] }, async () => {
  addExpert("pla", "PLA watch");
  write("experts/pla/knowledge/smile.md", JAPANESE_SPEECH.notes);
  await add("Swaption", ["swap shun"]);
  await add("SABR", [JAPANESE_SPEECH.sabr], "learned");
  // The second mistake joins the first one. Another way to write a term takes its place.
  await add("SWAPTION", ["swab shun"]);
  const [swaption, sabr] = await glossary();
  expect(swaption).toMatchObject({ write: "SWAPTION", heard: ["swap shun", "swab shun"], origin: "own", sources: [{ id: "pla" }] });
  expect(sabr).toMatchObject({ write: "SABR", heard: [JAPANESE_SPEECH.sabr], origin: "learned", sources: [] });
  expect(await (await add("SABR")).json()).toMatchObject({ error: { code: "term-exists", detail: "SABR" } });
  expect((await add("SABR", ["SABR"])).status).toBe(400);
  expect((await add("<SABR>")).status).toBe(400);
  // A mistake stands for one term only.
  await add("Saver", [JAPANESE_SPEECH.sabr]);
  expect((await glossary()).find(({ write }) => write === "SABR")!.heard).toEqual([]);

  // What is in the knowledge stays away, too.
  await remove("Vega");
  await remove("SWAPTION");
  await remove("SABR");
  const left = await writes();
  for (const gone of ["Vega", "swaption", "SWAPTION", "SABR"]) expect(left).not.toContain(gone);
  expect(JSON.parse(file())).toEqual({
    terms: [{ write: "Saver", heard: [JAPANESE_SPEECH.sabr] }],
    ignored: ["Vega", "SWAPTION"],
  });
  await add("Vega", [], "found");
  expect(await writes()).toContain("Vega");
  expect(JSON.parse(file()).ignored).toEqual(["SWAPTION"]);
});

test("a mistake is put right wherever it is in a sentence", { tags: ["VOICE-10"] }, async () => {
  await useAzure({ text: "Saber and the swap shun book: SABER is off, a sabers model isn't. Swaption" });
  await add("SABR", ["saber"], "learned");
  await add("swaption", ["Swap shun"]);
  expect(await say()).toMatchObject({
    text: "SABR and the swaption book: SABR is off, a sabers model isn't. Swaption",
    fixed: [{ from: "Saber", to: "SABR" }, { from: "swap shun", to: "swaption" }, { from: "SABER", to: "SABR" }],
  });
  // What is right already isn't put right.
  await useAzure({ text: "SABR" });
  await add("SABR", ["sabr"], "learned");
  expect(await say()).toMatchObject({ text: "SABR", fixed: [], terms: ["SABR"] });
  // In katakana, it can also come out a little differently.
  const { sabr, likeSabr: [like] } = JAPANESE_SPEECH;
  await useAzure({ text: like! });
  await add("SABR", [sabr], "learned");
  expect(await say()).toMatchObject({ text: "SABR", fixed: [{ from: like, to: "SABR" }] });
});

test("a mistake in the file of the glossary is named", { tags: ["VOICE-12"] }, async () => {
  write("glossary.json", '{ "terms": [{ "wirte": "PLA" }] }');
  expect(await get("/api/glossary")).toMatchObject({ error: { code: "glossary-invalid", detail: expect.stringContaining("wirte") } });
});

test("Azure OpenAI gets the recording, the terms and the language", { tags: ["VOICE-5", "VOICE-8", "VOICE-14"] }, async () => {
  const requests = await useAzure({ text: `${JAPANESE_SPEECH.heard}\n` });
  addExpert("pla", "PLA watch");
  addExpert("stock", "Stock");
  const many = Array.from({ length: 120 }, (_, index) => `STOCK-${index}A`).join(", ");
  write("experts/stock/knowledge/many.md", `${many}\n${many}`);
  write("experts/pla/knowledge/smile.md", JAPANESE_SPEECH.notes);
  await add("Vega", [JAPANESE_SPEECH.vega]);
  await add("VaR", [JAPANESE_SPEECH.bar]);

  expect(await say("?expert=pla")).toEqual({
    text: JAPANESE_SPEECH.right,
    heard: JAPANESE_SPEECH.heard,
    fixed: [{ from: JAPANESE_SPEECH.vega, to: "Vega" }],
    terms: ["PLA"],
  });
  const [{ url, key, form } = {} as never] = requests;
  expect(url).toBe("/openai/v1/audio/transcriptions");
  expect(key).toBe("test-key");
  expect(form.get("model")).toBe("gpt-transcribe");
  expect(Buffer.from(await (form.get("file") as File).arrayBuffer())).toEqual(recording(voice));
  // The user's own ones, those of the expert, and then the others
  const hints = form.getAll("keywords[]");
  expect(hints).toHaveLength(100);
  expect(hints.slice(0, 2)).toEqual(["VaR", "Vega"]);
  expect(hints.slice(2, 6)).toEqual(expect.arrayContaining(["PLA", "Expected Shortfall", "swaption"]));
  expect(hints.at(-1)).toMatch(/^STOCK/);
  expect(form.getAll("languages[]")).toEqual([]);

  await say("?language=ja");
  expect(requests[1]!.form.getAll("languages[]")).toEqual(["ja", "en"]);
});

test("Azure OpenAI is asked with the version and the deployment in the settings", { tags: ["VOICE-5"] }, async () => {
  const requests = await useAzure({ text: "Yes" });
  await changeSetting("azure.apiVersion", "2026-08-01-preview");
  await changeSetting("voice.azureDeployment", "my speech");
  expect(await say()).toMatchObject({ text: "Yes", fixed: [], terms: [] });
  expect(requests[0]!.url).toBe("/openai/deployments/my%20speech/audio/transcriptions?api-version=2026-08-01-preview");
});

test("the reason is there when Azure OpenAI gives no text", { tags: ["VOICE-12"] }, async () => {
  await changeSetting("voice.transcribe", "azure");
  await changeSetting("azure.baseUrl");
  expect(await say()).toMatchObject({ error: { code: "azure-endpoint-missing" } });
  await useAzure({ error: { message: "The deployment doesn't exist" } }, 404);
  expect(await say()).toMatchObject({ error: { code: "speech-failed", detail: "The deployment doesn't exist" } });
  await useAzure("no JSON", 500);
  expect(await say()).toMatchObject({ error: { code: "speech-failed", detail: "HTTP 500" } });
  await changeSetting("azure.baseUrl", "http://127.0.0.1:9");
  expect(await say()).toMatchObject({ error: { code: "speech-failed" } });
  vi.stubEnv("AZURE_OPENAI_API_KEY", undefined);
  expect(await say()).toMatchObject({ error: { code: "api-key-missing", detail: "AZURE_OPENAI_API_KEY" } });
});

test("a word that takes the place of another one is a correction", { tags: ["VOICE-10"] }, () => {
  const { calibrate, calibrated, sabr, month, wrongMonth, byMonth } = JAPANESE_SPEECH;
  const find = (before: string, after: string, text = before) => findCorrections(before, after, [{ text, at: 0 }]);
  expect(find(calibrate, calibrated)).toEqual([{ heard: sabr, write: "SABR" }]);
  expect(find(byMonth(wrongMonth), byMonth(month))).toEqual([{ heard: wrongMonth, write: month }]);
  // Only a part of the word is different.
  expect(find("Look at RTPR.", "Look at RTPL.")).toEqual([{ heard: "RTPR", write: "RTPL" }]);
  expect(find("the shortfall is", "the Expected Shortfall is")).toEqual([
    { heard: "shortfall", write: "Expected Shortfall" },
  ]);
  // The user goes on writing, before and behind it.
  expect(find("Fit saver", "Please: Fit SABR. Then send it to me.")).toEqual([{ heard: "saver", write: "SABR" }]);
  expect(find("Fit saver to the via smile", "Fit SABR again to the Vega smile")).toEqual([
    { heard: "saver", write: "SABR" },
    { heard: "via", write: "Vega" },
  ]);
  expect(find("Fit saver", "Fit something else that is much-longer-than-any-term")).toEqual([
    { heard: "saver", write: "something" },
  ]);
  expect(find("Fit saver", "Fit something-longer-than-any-term")).toEqual([]);
  // Something was added, left out or said in another way.
  for (const after of ["Fit it", "Fit it again", "Fit", "", "Do that first, then fit", "Fit it (all)"]) {
    expect(find("Fit it", after), after).toEqual([]);
  }
  // A term came out as several words. If they aren't like it, the user says it in another way.
  for (const [pieces, term] of [["swap shun", "swaption"], ["say bur", "SABR"], ["short fall", "Expected Shortfall"]]) {
    expect(find(`Check the ${pieces} again.`, `Check the ${term} again.`)).toEqual([{ heard: pieces, write: term }]);
  }
  for (const [words, other] of [["value at risk", "VaR"], ["the big one", "portfolio"]]) {
    expect(find(`Check ${words} again.`, `Check ${other} again.`), words).toEqual([]);
  }
  // This word was typed.
  expect(find("Fit saver again", "Fit SABR again", "again")).toEqual([]);
});
