import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { expect, test } from "vitest";

/** Folders that hold everything about one SDK, behind server/engine.ts */
const HOMES = {
  "@microsoft/copilot-sdk": "server/copilot/",
  "@anthropic-ai/claude-agent-sdk": "server/claude/",
};

test.for(Object.entries(HOMES))("only its engine uses %s", { tags: ["repo"] }, ([sdk, home]) => {
  const users = globSync("{server,shared,web}/**/*.{ts,tsx}")
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => readFileSync(path, "utf8").includes(`from "${sdk}"`));
  expect(users).not.toEqual([]);
  expect(users.filter((path) => !path.startsWith(home))).toEqual([]);
});

test("the packed app has every package that it uses", { tags: ["repo"] }, () => {
  const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"));
  const used = globSync("{server,shared,desktop}/**/*.{ts,cjs}")
    .filter((path) => basename(path) !== "pack.ts")
    // Types are gone when the app runs.
    .map((path) => readFileSync(path, "utf8").replace(/^import type [^;]+;/gm, ""))
    .flatMap((text) => [...text.matchAll(/(?:from |import\()"((?:@[\w-]+\/)?[\w-]+)["/]/g)])
    .map(([, name]) => name);
  const packed = [...Object.keys(dependencies), "electron"];
  expect(used).toContain("hono");
  expect(used.filter((name) => !packed.includes(name!))).toEqual([]);
});
