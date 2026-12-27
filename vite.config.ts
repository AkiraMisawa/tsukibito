import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";
import { CoverageReporter } from "./test/coverage.ts";
import { DecisionReporter } from "./test/decisions.ts";
import { PATIENCE_MS } from "./test/patience.ts";
import { readSpecs, SpecReporter, specTags } from "./test/specs.ts";

// What only a real model can show is checked by eval/.
const specs = readSpecs((id) => !id.startsWith("JUDGE-"));

// Used in development only. The server accepts its own origin only, so set that too.
const server = process.env.TSUKIBITO_SERVER ?? "http://127.0.0.1:4321";

/** The tests of what works the same with every engine. They run once with each. */
const SHARED_TESTS =
  "test/{background,chat,development,effort,experts,graphs,projects,requests,review-requests,reviews,safety,standards,task-help,tokens,triggers,usage}.test.ts";
const CLAUDE_TESTS = "test/claude.test.ts";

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
    projects: [
      {
        extends: true,
        test: { name: "copilot", include: ["test/**/*.test.ts"], exclude: [CLAUDE_TESTS] },
      },
      {
        extends: true,
        test: {
          name: "claude",
          include: [SHARED_TESTS, CLAUDE_TESTS],
          env: { TEST_ENGINE: "claude" },
        },
      },
    ],
    tags: specTags(specs),
    globalSetup: "test/build.ts",
    coverage: {
      enabled: true,
      include: ["server/**", "shared/**"],
      exclude: [
        // These run in processes of their own. test/screen.test.ts starts the first one.
        ...["server/main.ts", "server/login.ts", "server/claude/login.ts"],
        // Texts. test/language.test.ts checks that none is missing.
        "shared/locales/{en,ja}.ts",
      ],
      reporter: [],
    },
    reporters: [
      ...configDefaults.reporters,
      new SpecReporter(specs),
      new CoverageReporter(),
      new DecisionReporter(),
    ],
    // Windows takes a moment to start a program. The SDK is one, and Git starts many for one test.
    testTimeout: process.platform === "win32" ? 60_000 : 30_000,
    hookTimeout: 30_000,
    expect: { poll: { timeout: PATIENCE_MS } },
  },
});
