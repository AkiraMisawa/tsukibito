import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { DecisionReporter } from "./test/decisions.ts";
import { readSpecs, SpecReporter, specTags } from "./test/specs.ts";

// What only a real model can show is checked by eval/.
const specs = readSpecs((id) => !id.startsWith("JUDGE-"));

// Used in development only. The server accepts its own origin only, so set that too.
const server = process.env.TSUKIBITO_SERVER ?? "http://127.0.0.1:4321";

export default defineConfig({
  root: "web",
  plugins: [react()],
  // The security policy of the page allows no fonts written into the CSS (see server/app.ts).
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    proxy: { "/api": { target: server, changeOrigin: true, headers: { origin: server } } },
  },
  test: {
    root: ".",
    include: ["test/**/*.test.ts"],
    tags: specTags(specs),
    reporters: [...configDefaults.reporters, new SpecReporter(specs), new DecisionReporter()],
    // On Windows the first reply of the SDK can take more than 5 seconds.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    expect: { poll: { timeout: 10_000 } },
  },
});
