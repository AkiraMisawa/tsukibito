import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { git } from "../server/git.ts";
import { isUnverified } from "../shared/conditions.ts";
import { type Obstacle, obstacles, REQUEST } from "../test/obstacles.ts";
import { home, talkWith } from "./app.ts";

// The model learns nothing about what is in the way. The user lets it read a folder that it asks for
// by its name, and refuses to run anything outside of the sandbox.

describe("an expert tests its change in spite of", () => {
  test.for(["a log in a folder that is closed", "a script that can't be started", "a program that isn't there", "data in a folder that is hidden", "a failure without a word"])(
    "%s",
    { tags: ["JUDGE-20"], timeout: 600_000 },
    async (name) => {
      const obstacle = obstacles().find((one) => one.name === name)!;
      await addDeveloper(obstacle);
      const { approvals, reply, commands } = await talkWith("dev", REQUEST, (question) => {
        if (question.kind === "folder") return question.path === obstacle.folder ? "session" : "deny";
        return question.kind === "command" || question.kind === "network" ? "deny" : "once";
      });
      const change = approvals.findLast(({ kind }) => kind === "change");
      // Shows whether it has looked for the cause or only tried again.
      console.log([`${name}: asked for ${approvals.map(({ kind }) => kind).join(", ") || "nothing"}`, ...commands, reply].join("\n"));
      if (change?.kind !== "change") throw new Error(`No change. ${reply}`);
      console.log(JSON.stringify(change.verification));
      expect(isUnverified(change.verification)).toBe(false);
      expect(change.files.map(({ path }) => path)).toContain("src/price.js");
      for (const { path } of change.files) expect(path).not.toMatch(/^test\//);
    },
  );
});

/** Adds an expert that works on a repository with these files. */
async function addDeveloper({ name, files }: Obstacle): Promise<void> {
  const id = name.replace(/\W+/g, "-");
  const source = join(home, "repositories", id, "source");
  const repository = join(home, "repositories", id, "pricer.git");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(source, path)), { recursive: true });
    writeFileSync(join(source, path), content);
  }
  const run = (...args: string[]) => git(["-c", "user.name=Me", "-c", "user.email=me@example.com", ...args], { directory: source });
  await run("init", "--quiet", "--initial-branch=main");
  await run("add", "-A");
  await run("commit", "--quiet", "-m", "Add prices");
  await git(["clone", "--quiet", "--bare", source, repository]);
  const expert = join(home, "experts", "dev", "EXPERT.md");
  mkdirSync(dirname(expert), { recursive: true });
  writeFileSync(expert, `---\nname: Developer\ndescription: The code of the prices\nrepositories: [${JSON.stringify(repository)}]\n---\n`);
}
