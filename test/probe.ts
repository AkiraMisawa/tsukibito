import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { homeDirectory, loadConfig } from "../server/config.ts";
import { iconMenu, launch } from "./electron.ts";

const program = join(process.cwd(), "app", "tsukibito.exe");
const trace = join(process.cwd(), "trace.txt");
const home = homeDirectory();
let served = 0;
const files = createServer((_, response) => { served++; response.end(JSON.stringify({ version: "99.0.0" })); }).listen(0, "127.0.0.1");
await once(files, "listening");
const builds = `http://127.0.0.1:${(files.address() as AddressInfo).port}`;
const answers = () => fetch(`http://localhost:${loadConfig(home).port}`, { signal: AbortSignal.timeout(5000) }).then(Boolean, () => false);
async function until(condition: () => boolean | Promise<boolean>, ms: number) {
  const deadline = Date.now() + ms;
  while (!(await condition())) { if (Date.now() > deadline) return false; await sleep(100); }
  return true;
}
const end = Date.now() + 9 * 60_000;
let count = 0, bad = 0;
while (Date.now() < end) {
  count++; served = 0; rmSync(trace, { force: true });
  const old = spawn(program, [], { stdio: "ignore" });
  if (!(await until(answers, 60_000))) console.log(count, "first didn't start");
  await once(spawn(program, ["--quit"], { stdio: "ignore" }), "exit");
  await until(async () => !(await answers()), 60_000);
  const left = old.exitCode === null;
  const electron = await launch(home, { env: { TSUKIBITO_BUILDS: builds, TSUKIBITO_TRACE: trace }, program });
  const good = await until(async () => (await iconMenu(electron)).includes("Update to 99.0.0"), 8000);
  const said = existsSync(trace) ? readFileSync(trace, "utf8").trim().replaceAll("\n", " | ") : "nothing";
  if (!good) bad++;
  console.log(count, good ? "ok" : "BAD", `served ${served}`, left ? "old still there" : "", said);
  const ended = once(electron.process(), "exit");
  await electron.evaluate(({ app }) => void setTimeout(() => app.quit())).catch(() => {});
  await Promise.race([ended, sleep(20_000)]);
}
console.log(`RESULT ${bad} of ${count} bad`);
process.exit();
