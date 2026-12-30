import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { onTestFinished, vi } from "vitest";
import { home } from "./harness.ts";

/** Writes a file under the data folder of the running test and returns its path. */
export function write(path: string, content: string | Uint8Array): string {
  const target = join(home, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

/** Makes an expert with one knowledge file and one skill, and returns its folder. */
export function addExpert(id: string, name: string, settings = ""): string {
  const folder = `experts/${id}`;
  write(
    `${folder}/EXPERT.md`,
    `---\nname: ${name}\ndescription: Work about ${id}\n${settings}---\n\nInstructions for ${id}\n`,
  );
  write(`${folder}/knowledge/index.md`, `- [facts](facts.md): facts about ${id}\n`);
  write(`${folder}/knowledge/facts.md`, `Body of the facts about ${id}\n`);
  write(
    `${folder}/skills/count/SKILL.md`,
    `---\nname: count\ndescription: When counting ${id}\n---\n\nBody of the skill for ${id}\n`,
  );
  return join(home, folder);
}

/**
 * Makes a folder of the user, which the app has no part in. The function that it returns writes a
 * file there, each one an hour newer than the one before.
 */
export function addGivenFolder(): (name: string, content: string | Uint8Array) => string {
  const folder = mkdtempSync(join(tmpdir(), "given-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  let hour = 0;
  return (name, content) => {
    const path = join(folder, name);
    writeFileSync(path, content);
    const time = new Date(Date.UTC(2026, 11, 1, hour++));
    utimesSync(path, time, time);
    return path;
  };
}

/** Lets folders be silent for the app from now on, once `hush` has been called for them. */
export function silenceFolders() {
  const program = pathToFileURL(join(import.meta.dirname, "silent-folders.ts"));
  vi.stubEnv("NODE_OPTIONS", `${process.env.NODE_OPTIONS ?? ""} --import ${program}`);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => void vi.useRealTimers());
  return {
    hush: (path: string) => writeFileSync(`${path}.silent`, ""),
    wake: (path: string) => rmSync(`${path}.silent`),
    /** Until the app no longer waits for a folder */
    losePatience: () => void vi.advanceTimersByTime(20_000),
  };
}

/** A folder in the home folder, which commands don't see */
export function hiddenFolder(): string {
  const folder = mkdtempSync(join(homedir(), ".tsukibito-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, "data"));
  writeFileSync(join(folder, "data", "prices.txt"), "four apples");
  return folder;
}
