import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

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
    // On Windows the first reply of the SDK can take more than 5 seconds.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
