import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// 開発時だけ使う転送先。サーバーは同じオリジンからの要求しか受けないので、originも合わせる。
const server = process.env.TSUKIBITO_SERVER ?? "http://127.0.0.1:4321";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    proxy: { "/api": { target: server, changeOrigin: true, headers: { origin: server } } },
  },
  test: {
    root: ".",
    include: ["test/**/*.test.ts"],
    // Windowsでは、SDKの実行部分が最初の返答を出すまでに5秒を超えることがある。
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
