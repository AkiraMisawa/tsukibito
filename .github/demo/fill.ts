// Sends the invented requests to the running app. node fill.ts <port of the app> <home>
import { setTimeout as sleep } from "node:timers/promises";

const [, , port = "4700", home = "/tmp/demo-home"] = process.argv;
const url = `http://localhost:${port}`;
const model = "azure/gpt-5";

async function post(path: string, body: object = {}): Promise<Response> {
  const response = await fetch(url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response;
}
async function ask(text: string, expert?: string) {
  const { id } = (await (await post("/api/chats", { model, expert })).json()) as { id: string };
  await post(`/api/chats/${id}/messages`, { text, model });
  await sleep(600);
}
const trigger = (expert: string, title: string, when: object) =>
  post("/api/triggers", { expert, title, message: title, when, maxTokens: 200_000, maxRunsPerDay: 3, enabled: true });

for (let tries = 0; !(await fetch(url).catch(() => null)); tries++) {
  if (tries > 60) throw new Error("The app doesn't answer");
  await sleep(250);
}
const project = async (name: string, goal: string, experts: string[]) => {
  const response = await fetch(`${url}/api/projects`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, goal, instructions: "", experts, repositories: [], folders: [] }) });
  if (!response.ok) throw new Error(`projects: ${response.status} ${await response.text()}`);
};
await project("Capital model go-live", "The new capital model runs every night by the end of March", ["pla", "xva", "system"]);
await project("Month end in one day", "Price testing at month end is done within a day", ["pc"]);
await ask("What is on this week?");
await ask("Look at PLA every morning in the week of the results");
await ask("Say why the vega of the book jumped", "desk");
await ask("Add an arbitrage check to local vol", "model");
await ask("Build a tool that exports CVA by netting set", "xva");
await ask("Check the day-one P&L of a new swap", "pc");
await ask("Give a reference price for a callable bond", "desk");
await trigger("pla", "Investigate the PLA difference", { kind: "files", path: `${home}/batch/*/_DONE` });
await trigger("system", "Look into the failed nightly batch", { kind: "schedule", time: "06:15", days: [] });
await trigger("pc", "Explain the unexplained P&L", { kind: "schedule", time: "09:30", days: [1, 2, 3, 4, 5] });
await trigger("model", "Check the calibration error", { kind: "schedule", time: "07:00", days: [1] });
const { triggers } = (await (await fetch(`${url}/api/triggers`)).json()) as { triggers: { id: string }[] };
for (const { id } of triggers.slice(0, 3)) {
  await post(`/api/triggers/${id}/run`);
  await sleep(600);
}
await ask("Find why SABR calibration is unstable at short expiries", "model");
await ask("Check what changed in valuation library 4.2", "system");
await ask("Swaption quote differs from the screen", "desk");
await sleep(1500);
