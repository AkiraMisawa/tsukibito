// Fills a new home with invented experts and requests, and answers in place of Azure OpenAI.
// node demo.ts <home> <port of the app> <port of the fake model>
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [, , home = "/tmp/demo-home", port = "4700", modelPort = "4701"] = process.argv;

const save = (path: string, text: string) => {
  mkdirSync(dirname(`${home}/${path}`), { recursive: true });
  writeFileSync(`${home}/${path}`, text);
};

rmSync(home, { recursive: true, force: true });
for (const [id, name, description] of [
  ["xva", "XVA development", "The XVA pricer, the analytics it calls and in-house tools"],
  ["model", "Model development", "Building, testing and documenting pricing models"],
  ["system", "System development", "The valuation library and the nightly batch"],
  ["desk", "Desk support", "Questions from traders and sales"],
  ["pc", "Product Control", "Daily P&L explain and price testing at month end"],
  ["pla", "PLA analysis", "Differences between HPL and RTPL"],
]) {
  save(`experts/${id}/EXPERT.md`, `---\nname: ${name}\ndescription: ${description}\n---\n`);
}
const pla = "experts/pla";
save(`${pla}/knowledge/index.md`, "# Index\n\n- [HPL](hpl.md): trades valued again by the library\n- [Rates delta](delta.md)\n- [Currency basis](basis.md)\n- [Colour of the test](zone.md)\n");
save(`${pla}/knowledge/hpl.md`, "# HPL\n\nThe part of the daily P&L that comes from valuing the trades again with the library.\n\n| Item | Result file | Source | Code |\n|---|---|---|---|\n| HPL | `out/hpl_daily.csv` | Valuation library | `pnl/hpl.py` revalue |\n| Trade attributes | `out/trade_attr.csv` | Trade store | `pnl/attr.py` join_trades |\n\nChecked on 2026-12-17. See also: [Rates delta](delta.md)\n");
save(`${pla}/knowledge/delta.md`, "# Rates delta\n\nThe result file is `out/rtpl_delta.csv`.\n");
save(`${pla}/knowledge/basis.md`, "# Currency basis\n\n`risk/basis.py`\n");
save(`${pla}/knowledge/zone.md`, "# Colour of the test\n\n`pla/zone.py`\n");
save(`${pla}/skills/compare/SKILL.md`, "---\nname: compare\ndescription: Compare HPL and RTPL\n---\n\n# Compare HPL and RTPL\n\n1. Read the result files\n2. Take the difference for each risk factor\n");
save("batch/20261225/_DONE", "");
const config = {
  port: Number(port),
  language: process.env.UILANG ?? "en",
  azure: { baseUrl: `http://127.0.0.1:${modelPort}`, models: [{ id: "gpt-5" }, { id: "gpt-5-mini" }] },
  prices: { "gpt-5": { input: 1.25, cached: 0.125, output: 10 } },
};
// Written as by hand, for the pictures of the JSON editor.
const [first, ...rest] = JSON.stringify(config, null, 2).split("\n  ");
save("config.json", [first, '"$schema": "./config.schema.json",', ...rest].join("\n  ").replace('"azure"', '// Two deployments in the test subscription\n  "azure"') + "\n");
type Step = { text?: string; call?: { name: string; args: object }; hang?: boolean };
type Script = { key: string; tokens: number; steps: Step[] };
const finish = (conclusion: string): Step => ({ call: { name: "finish_request", args: { conclusion } } });
const done = (key: string, tokens: number, conclusion: string): Script => ({
  key, tokens, steps: [finish(conclusion), { text: `${conclusion}.` }],
});
const working = (key: string, tokens: number): Script => ({ key, tokens, steps: [{ hang: true }] });

const scripts: Script[] = [
  { key: "Why did CVA move overnight?", tokens: 5100, steps: [
    { call: { name: "ask_expert", args: { expert: "xva", title: "Explain the overnight CVA move", message: "Explain the overnight CVA move for the user" } } },
    { text: "XVA development looked into it. CVA rose by 1.8 million, and nearly all of it comes from **wider credit spreads for two counterparties**. Rates explain 0.1 million, and there were no new trades." },
  ] },
  { key: "Explain the overnight CVA move", tokens: 21400, steps: [finish("Wider credit spreads for two counterparties"), { text: "CVA rose by 1.8 million. Credit spreads of two counterparties explain 1.7 million and rates 0.1 million." }] },
  { key: "Investigate the PLA difference", tokens: 48200, steps: [
    { text: "The difference is above the usual limit. Compared by risk factor, only vega doesn't match. Figures are in millions.\n\n| Risk factor | HPL | RTPL | Difference |\n|---|---|---|---|\n| Rates delta | -420 | -420 | 0 |\n| Vega | 185 | 31 | -154 |\n| Currency basis | 64 | 64 | 0 |\n| Time decay | 12 | 12 | 0 |\n\nThe vega in RTPL stops at the 10-year point. With the missing 20-year and 30-year points the difference is gone. I would like to write that down, so that nobody has to look for it again.",
      call: { name: "create", args: { path: `${home}/${pla}/knowledge/vega.md`, file_text: "# Vega\n\nRTPL can miss the 20-year and 30-year points of swaption vega.\n\n- Result file: `out/rtpl_vega.csv`, column `bucket`\n- Code: `risk/vega.py`, `bucket_map`\n- Found in: the nightly batch of 12/24\n" } } },
    finish("RTPL missed the 20-year and 30-year points of vega"),
    { text: "I wrote it down. Next time I check these points first." },
  ] },
  { key: "Show GBP/JPY", tokens: 6200, steps: [
    { call: { name: "draw_graph", args: { title: "GBP/JPY, last 12 months (sample data)", url: `http://127.0.0.1:${modelPort}/rates.csv`, extremes: true } } },
    { text: "The highest and the lowest rate of the year are marked in the chart." },
  ] },
  { key: "Swaption quote differs from the screen", tokens: 12900, steps: [{ text: "The vol surface didn't update from 8:50 to 9:20, so the quote used old vols. It matches the screen again now.\n\nHow should I put it to the trader?" }] },
  { key: "in the week of the results", tokens: 4100, steps: [
    { text: "I would start it every morning at 8.", call: { name: "save_trigger", args: { expert: "pla", title: "PLA in the week of the results", message: "Look at the PLA of the day before and write down what drives large differences", when: { kind: "schedule", time: "08:00", days: [1, 2, 3, 4, 5] } } } },
    { text: "It is switched on." },
  ] },
  { key: "What is on this week?", tokens: 5200, steps: [{ text: "The meeting with model validation is on Wednesday, and price testing for month end on Friday." }] },
  working("Check what changed in valuation library 4.2", 31400),
  working("Explain the unexplained P&L", 8100),
  working("Find why SABR calibration is unstable at short expiries", 40300),
  done("Look into the failed nightly batch", 22700, "Market data was 12 minutes late, the second run worked"),
  done("Give a reference price for a callable bond", 9800, "Two prices, one for each assumption"),
  done("Check the day-one P&L of a new swap", 18500, "A fee was entered twice"),
  done("Build a tool that exports CVA by netting set", 71500, "It exports one row per netting set"),
  done("Add an arbitrage check to local vol", 88600, "Three expiries break the condition"),
  done("Say why the vega of the book jumped", 14200, "Trades moved to the next expiry bucket"),
];

/** An invented year of daily rates, the same on every run */
function rates(): string {
  const rows = ["date,GBP/JPY"];
  for (let day = 0; day < 365; day++) {
    const date = new Date(Date.UTC(2025, 11, 26 + day));
    if (date.getUTCDay() % 6 === 0) continue;
    const rate = 199 + 7 * Math.sin(day / 58) + 2.4 * Math.sin(day / 13) + Math.sin(day * 1.7) * 0.7 + day / 60;
    rows.push(`${date.toISOString().slice(0, 10)},${rate.toFixed(2)}`);
  }
  return rows.join("\n");
}

type Item = { type?: string; role?: string };
createServer(async (request, response) => {
  if (request.method === "GET") return response.writeHead(200, { "content-type": "text/csv" }).end(rates());
  const body = JSON.parse(Buffer.concat(await request.toArray()).toString()) as { model: string; input: Item[] };
  const asked = JSON.stringify(body.input.filter(({ role }) => role === "user"));
  const script = scripts.find(({ key }) => asked.includes(key.replaceAll('"', '\\"'))) ?? { tokens: 900, steps: [{ text: "This is a sample reply." }] };
  const at = body.input.filter(({ type }) => type === "function_call").length;
  const step: Step = script.steps[Math.min(at, script.steps.length - 1)]!;

  let number = 0;
  const send = (type: string, data: object) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: number++, ...data })}\n\n`);
  const reply = { id: "resp", object: "response", created_at: 0, model: body.model, output: [] as object[] };
  response.writeHead(200, { "content-type": "text/event-stream" });
  send("response.created", { response: { ...reply, status: "in_progress" } });
  if (step.hang) return;
  if (step.text) {
    const id = `msg_${at}`;
    const place = { item_id: id, output_index: 0, content_index: 0 };
    const part = { type: "output_text", text: step.text, annotations: [] };
    const item = { id, type: "message", role: "assistant", status: "completed", content: [part] };
    send("response.output_item.added", { output_index: 0, item: { ...item, status: "in_progress", content: [] } });
    send("response.content_part.added", { ...place, part: { ...part, text: "" } });
    for (const delta of step.text.match(/\s*\S+/g)!) {
      send("response.output_text.delta", { ...place, delta });
      await sleep(Number(process.env.WORD_MS ?? 15));
    }
    send("response.output_text.done", { ...place, text: step.text });
    send("response.output_item.done", { output_index: 0, item });
    reply.output.push(item);
  }
  if (step.call) {
    if (!step.text) await sleep(Number(process.env.WORD_MS ?? 15) * 30);
    const call = { id: `fc_${at}`, type: "function_call", call_id: `call_${Date.now()}_${at}`, name: step.call.name, arguments: JSON.stringify(step.call.args), status: "completed" };
    const index = reply.output.length;
    send("response.output_item.added", { output_index: index, item: { ...call, arguments: "", status: "in_progress" } });
    send("response.function_call_arguments.done", { item_id: call.id, output_index: index, arguments: call.arguments });
    send("response.output_item.done", { output_index: index, item: call });
    reply.output.push(call);
  }
  const { tokens } = script;
  const usage = { input_tokens: tokens, output_tokens: Math.round(tokens / 40), total_tokens: Math.round(tokens * 1.025), input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
  send("response.completed", { response: { ...reply, status: "completed", usage } });
  response.end();
}).listen(Number(modelPort), "127.0.0.1");
