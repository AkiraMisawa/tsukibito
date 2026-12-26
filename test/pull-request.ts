// Fails when a pull request changes the app but neither SPEC.md nor its own description says what
// that means for the behavior. Runs in .github/workflows/pull-request.yml.
import { execFileSync } from "node:child_process";

const APP = /^(cli|server|web|shared)\//;
const SECTION = "Specification";
const COMMENT = /<!--.*?-->/gs;

const { BASE, DESCRIPTION = "" } = process.env;
if (!BASE) throw new Error("BASE must name the commit to compare with");

const changed = execFileSync("git", ["diff", "--name-only", `${BASE}...HEAD`], { encoding: "utf8" })
  .trim()
  .split("\n");
const explanation = DESCRIPTION.split(/^## /m)
  .find((section) => section.startsWith(SECTION))
  ?.slice(SECTION.length)
  .replace(COMMENT, "")
  .trim();

if (changed.some((path) => APP.test(path)) && !changed.includes("SPEC.md") && !explanation) {
  console.error(
    "This pull request changes the app but not SPEC.md. If its behavior changes, update SPEC.md. " +
      'If not, say why in the section "Specification" of the description.',
  );
  process.exitCode = 1;
}
