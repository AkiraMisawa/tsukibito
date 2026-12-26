// Runs the server in a Node process of its own, and only the window here.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
const server = spawn(process.execPath, ["server/main.ts"], { stdio: "inherit" });
process.on("exit", () => server.kill());
while (!(await fetch(`http://localhost:${process.env.TRIAL_PORT}`).catch(() => null))) await sleep(50);
process.env.TRIAL_APART = "1";
await import("./main.mjs");
