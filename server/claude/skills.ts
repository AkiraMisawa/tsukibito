import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDocument } from "yaml";
import { FRONT_MATTER } from "../experts.ts";

/**
 * Tells an expert which procedures its folder has, so that it can read the one that fits. The SDK
 * could load skills by itself, but theirs may start commands.
 */
export function describeSkills(directory: string): string {
  const paths = globSync("skills/*/SKILL.md", { cwd: directory }).sort();
  if (paths.length === 0) return "";
  const lines = paths.map((path) => {
    const [, header = ""] = FRONT_MATTER.exec(readFileSync(join(directory, path), "utf8")) ?? [];
    const settings = parseDocument(header);
    const description = settings.has("description") ? `: ${settings.get("description")}` : "";
    return `- ${path.replaceAll("\\", "/")}${description}`;
  });
  return `\n\n# Skills\nRead the file before you follow one.\n${lines.join("\n")}`;
}
