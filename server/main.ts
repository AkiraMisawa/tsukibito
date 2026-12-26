import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Agent } from "./agent.ts";
import { createApp } from "./app.ts";
import { homeDirectory, loadConfig } from "./config.ts";

try {
  const home = homeDirectory();
  const config = loadConfig(home);
  const agent = await Agent.start(config, home);
  const app = createApp(agent, fileURLToPath(new URL("../dist", import.meta.url)));

  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: config.port }, () => {
    console.log(`tsukibito を起動しました: http://localhost:${config.port}`);
  });
  server.on("error", (error) => {
    console.error(`起動できませんでした: ${error.message}`);
    process.exit(1);
  });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
      await agent.stop();
      process.exit(0);
    });
  }
} catch (error) {
  console.error(`起動できませんでした: ${(error as Error).message}`);
  process.exit(1);
}
