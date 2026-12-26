import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { readSpecs, SpecReporter, specTags } from "../test/specs.ts";

const specs = readSpecs((id) => id.startsWith("JUDGE-"));

export default defineConfig({
  root: join(import.meta.dirname, ".."),
  test: {
    include: ["eval/**/*.eval.ts"],
    tags: specTags(specs),
    reporters: ["verbose", new SpecReporter(specs)],
    // One request can take several calls to the model.
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
