import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { trustCertificatesOfComputer } from "./certificates.ts";
import { Host } from "./host.ts";
import { useProxyOfEnvironment } from "./proxy.ts";
import type { OpenView } from "./webPage.ts";

/**
 * Starts the app for the browsers of this computer. `openView` lets experts look at web apps. Throws with
 * the reason when it can't start.
 */
export async function serveApp(home: string, openView?: OpenView): Promise<{ host: Host; address: string }> {
  trustCertificatesOfComputer();
  useProxyOfEnvironment();
  const host = await Host.start(home, openView);
  const app = createApp(host, fileURLToPath(new URL("../dist", import.meta.url)));
  const { port } = host.config;
  await once(serve({ fetch: app.fetch, hostname: "127.0.0.1", port }), "listening");
  return { host, address: `http://localhost:${port}` };
}
