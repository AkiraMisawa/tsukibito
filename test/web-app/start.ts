import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { type FakeForge, startFakeForge } from "../fake-forge.ts";

const FILES = ["server.mjs", "index.html"];

/** Copies the files of the web app into a folder, and returns the folder. */
export function copyWebApp(folder: string): string {
  mkdirSync(folder, { recursive: true });
  for (const name of FILES) cpSync(join(import.meta.dirname, name), join(folder, name));
  return folder;
}

/** A repository with the web app */
export async function startForge(): Promise<FakeForge> {
  const forge = await startFakeForge();
  const read = (name: string) => [name, readFileSync(join(import.meta.dirname, name), "utf8")];
  await forge.commit(Object.fromEntries(FILES.map(read)));
  return forge;
}

/** Starts the web app without the app. Returns its address. */
export async function serveWebApp(): Promise<string> {
  const server = spawn(process.execPath, ["server.mjs", "0"], { cwd: import.meta.dirname });
  onTestFinished(() => void server.kill());
  const [said] = await once(server.stdout, "data");
  return `http://localhost:${/on (\d+)/.exec(String(said))![1]}`;
}
