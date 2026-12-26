import { execFileSync, execSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { App } from "./app.ts";
import { readIfExists } from "../server/files.ts";

/** Brings a copy of the repository up to date. Returns false when it already was. */
export async function update(app: Pick<App, "start" | "stop">, root: string): Promise<boolean> {
  if (!existsSync(join(root, ".git"))) {
    throw new Error(`Only a clone of the repository can be updated, and ${root} is none.`);
  }
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
  // Names the commit that dist/ is made from. Written last, so that an update cut short goes on next time.
  const builtPath = join(root, "dist", "commit");

  git("fetch");
  const latest = git("rev-parse", "@{upstream}");
  if (git("rev-parse", "HEAD") === latest && readIfExists(builtPath) === latest) return false;

  // Windows can't replace the files of a program while it runs.
  const wasRunning = await app.stop();
  try {
    git("merge", "--ff-only", "@{upstream}");
    // Unlike npm ci, this keeps the packages that are right already. On Windows that saves about a minute.
    execSync("npm install --no-save && npm run build", { cwd: root, stdio: "inherit" });
    writeFileSync(builtPath, git("rev-parse", "HEAD"));
  } finally {
    if (wasRunning) await app.start();
  }
  return true;
}
