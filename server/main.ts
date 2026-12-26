import { homeDirectory } from "./config.ts";
import { serveApp } from "./serve.ts";

try {
  const { host, address } = await serveApp(homeDirectory());
  console.log(`tsukibito is running at ${address}`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, async () => {
      await host.stop();
      process.exit(0);
    });
  }
} catch (error) {
  console.error(`tsukibito could not start: ${(error as Error).message}`);
  process.exit(1);
}
