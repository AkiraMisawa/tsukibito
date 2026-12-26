import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

/** Folders that hold everything about one SDK, behind server/engine.ts */
const HOMES = {
  "@github/copilot-sdk": "server/copilot/",
  "@anthropic-ai/claude-agent-sdk": "server/claude/",
};

test.for(Object.entries(HOMES))("only its engine uses %s", { tags: ["repo"] }, ([sdk, home]) => {
  const users = globSync("{server,shared,web}/**/*.{ts,tsx}")
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => readFileSync(path, "utf8").includes(`from "${sdk}"`));
  expect(users).not.toEqual([]);
  expect(users.filter((path) => !path.startsWith(home))).toEqual([]);
});
