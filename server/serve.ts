import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { trustCertificatesOfComputer } from "./certificates.ts";
import { Host } from "./host.ts";
import { useProxyOfEnvironment } from "./proxy.ts";

/** Starts the app for the browsers of this computer. Throws with the reason when it can't start. */
export async function serveApp(home: string): Promise<{ host: Host; address: string }> {
  trustCertificatesOfComputer();
  useProxyOfEnvironment();
  const host = await Host.start(home);
  const app = createApp(host, fileURLToPath(new URL("../dist", import.meta.url)));
  const { port } = host.config;
  await once(serve({ fetch: app.fetch, hostname: "127.0.0.1", port }), "listening");
  return { host, address: `http://localhost:${port}` };
}
