import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
