// Runs every trial once, each for at most a minute, and prints what it says.
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
const require = createRequire(import.meta.url);
const folder = import.meta.dirname;
const electron = require("electron");
const env = { ...process.env, VITE: join(folder, "../node_modules/vite/bin/vite.js"), NODE_PROGRAM: process.execPath };
const flags = process.platform === "linux" ? ["--no-sandbox", "--ozone-platform=headless", "--disable-gpu"] : [];
const run = (name, program, args, more = {}) => {
  const { status, signal, stdout, stderr, error } = spawnSync(program, args, { env: { ...env, ...more }, timeout: 70_000, encoding: "utf8", cwd: folder });
  console.log(`\n######## ${name}: ${status} ${signal ?? ""} ${error?.message ?? ""}\n${stdout}\n-- stderr\n${stderr.split("\n").filter((line) => !/ERROR:|trace-warnings/.test(line)).join("\n").slice(0, 3000)}`);
};
run("pane", electron, [...flags, folder]);
run("pane without the limit of its pages", electron, [...flags, folder], { UNLIMITED: "1" });
if (process.platform === "darwin") run("pane, listening only here", electron, [...flags, folder], { BIND: "localhost:*" });
run("views", electron, [...flags, join(folder, "small")]);
run("copilot exec", process.execPath, [join(folder, "copilot.mjs")]);
run("copilot user", process.execPath, [join(folder, "copilot.mjs")], { HOW: "user" });
