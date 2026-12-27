/**
 * How long tests wait for something to appear. Behind a click there can be dozens of Git processes,
 * and Windows takes a moment to start each of them.
 */
export const PATIENCE_MS = process.platform === "win32" ? 30_000 : 10_000;
