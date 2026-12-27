import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { trustCertificatesOfComputer } from "./certificates.ts";
import { homeDirectory } from "./config.ts";
import { Host } from "./host.ts";

try {
  trustCertificatesOfComputer();
  const host = await Host.start(homeDirectory());
  const app = createApp(host, fileURLToPath(new URL("../dist", import.meta.url)));
  const { port } = host.config;

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, () => {
    console.log(`tsukibito is running at http://localhost:${port}`);
  });
  server.on("error", fail);

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
      await host.stop();
      process.exit(0);
    });
  }
} catch (error) {
  fail(error as Error);
}

function fail(error: Error): never {
  console.error(`tsukibito could not start: ${error.message}`);
  process.exit(1);
}
