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

/** The tests of what works the same with every engine. They run once with each. One per line, so that branches seldom conflict */
const SHARED_TESTS = [
  "access",
  "app-desk",
  "attachments",
  "background",
  "begun-requests",
  "brief",
  "browser-tools",
  "changes",
  "chat",
  "commands",
  "comments",
  "conflicts",
  "development",
  "done-when",
  "evidence",
  "effort",
  "experts",
  "graphs",
  "inquiries",
  "judge",
  "limits",
  "line-notes",
  "notes",
  "ongoing",
  "ongoing-pause",
  "projects",
  "requests",
  "results-outside",
  "review-requests",
  "reviews",
  "safety",
  "secrets",
  "showing",
  "standards",
  "steps",
  "task-desk",
  "task-help",
  "threads",
  "tokens",
  "triggers",
  "usage",
  "unverified",
  "web-app-tools",
  "week",
].map((name) => `test/${name}.test.ts`);
const CLAUDE_TESTS = "test/claude.test.ts";

export default defineConfig({
  root: "web",
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        {
          // IBM Plex Sans JP stands 7% of its size too high in its line, which shows in every button.
          postcssPlugin: "level-font",
          AtRuleExit: {
            "font-face"(face) {
              const has = (text: string) => face.some((line) => line.toString().includes(text));
              if (!has("IBM Plex Sans JP") || has("ascent-override")) return;
              face.append(
                { prop: "ascent-override", value: "113%" },
                { prop: "descent-override", value: "37%" },
              );
            },
          },
        },
      ],
    },
  },
  // The security policy of the page allows no fonts written into the CSS (see server/app.ts).
  build: { outDir: "../dist", emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    proxy: { "/api": { target: server, changeOrigin: true, headers: { origin: server } } },
  },
  test: {
    root: ".",
    // Made-up accounts must not get into the keychain of whoever runs the tests, nor theirs into the tests.
    env: { COPILOT_DISABLE_KEYTAR: "1" },
    projects: [
      {
        extends: true,
        test: { name: "copilot", include: ["test/**/*.test.ts"], exclude: [CLAUDE_TESTS] },
      },
      {
        extends: true,
        test: {
          name: "claude",
          include: [...SHARED_TESTS, CLAUDE_TESTS],
          env: { TEST_ENGINE: "claude" },
        },
      },
    ],
    tags: specTags(specs),
    globalSetup: "test/build.ts",
    setupFiles: "test/conditions.ts",
    // A test that runs again must not find the functions that it has replaced.
    restoreMocks: true,
    coverage: {
      enabled: true,
      include: ["server/**", "shared/**"],
      exclude: [
        // These run in processes of their own. test/screen.test.ts starts the first one.
        ...["server/main.ts", "server/login.ts", "server/claude/login.ts", "server/pdfProcess.ts"],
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
