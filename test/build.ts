import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    /** The folder with the built screen */
    webRoot: string;
    /** The folder where the browser tests note which code has run */
    webCoverage: string;
  }
}

/** Builds the screen once for all tests, as `npm start` does. */
export default async function setup({ provide }: TestProject): Promise<() => void> {
  const folder = mkdtempSync(join(tmpdir(), "tsukibito-web-"));
  const webRoot = join(folder, "dist");
  // Vitest sets this to "test", which would make a development build. That behaves differently.
  const { NODE_ENV } = process.env;
  process.env.NODE_ENV = "production";
  // Minified code has fewer lines, so it would hide which ones have run.
  await build({ logLevel: "error", build: { outDir: webRoot, sourcemap: true, minify: false } });
  process.env.NODE_ENV = NODE_ENV;

  provide("webRoot", webRoot);
  provide("webCoverage", mkdtempSync(join(folder, "coverage-")));
  return () => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
