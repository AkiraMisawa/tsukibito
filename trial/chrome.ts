import { chromium } from "playwright-core";
import { homedir, loadavg } from "node:os";
import { WebPage, type OpenView } from "../server/webPage.ts";
import { WebServer } from "../server/webServer.ts";
import { programFolders } from "../server/sandbox.ts";
import { mkdtempSync, cpSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const id = process.argv[2]; const end = Date.now() + 40_000; let n = 0;
while (Date.now() < end) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hang-"))); for (const f of ["server.mjs", "index.html"]) cpSync(join(import.meta.dirname, "../test/web-app", f), join(dir, f));
  const laps: string[] = []; let t = Date.now(); const lap = (name: string) => { laps.push(`${name} ${Date.now() - t}`); t = Date.now(); };
  const sandboxed = await WebServer.hasSandbox(); lap("hasSandbox");
  const server = await WebServer.start("node server.mjs $PORT", { directory: dir, view: { hidden: [homedir()], open: programFolders() }, sandboxed, signal: AbortSignal.timeout(80_000) }); lap("server");
  const browser = await chromium.launch({ channel: "chrome", executablePath: process.env.CHROME_PATH }); lap("launch");
  const seen: string[] = []; const zero = Date.now();
  const openView: OpenView = async () => {
    const page = await browser.newPage(); lap("newPage"); const protocol = await page.context().newCDPSession(page); lap("session");
    return { send: async (m, p) => { const s = Date.now(); try { return await protocol.send(m as never, p as never) as never; } finally { seen.push(`${s - zero} > ${m} took ${Date.now() - s}`); } },
      on: (l) => void protocol.on("event", ({ method, params }: any) => { const { requestId, frameId, loaderId, type, request, frame, errorText } = params; seen.push(`${Date.now() - zero} < ${method} ${JSON.stringify({ requestId, frameId, loaderId, type, url: request?.url, frame: frame && { id: frame.id, loaderId: frame.loaderId, url: frame.url }, errorText })}`); l(method, params); }),
      picture: () => page.screenshot(), close: () => void page.context().close().catch(() => {}) };
  };
  const page = await WebPage.open(openView, server.address, "/orders"); lap("open"); const o = Date.now() - zero;
  await page.do("press Find"); lap("press");
  await page.read(); lap("read"); await page.picture(); lap("picture"); page.close(); await browser.close(); lap("close"); await server.stop(); lap("stop");
  const slow = laps.some((x) => Number(x.split(" ")[1]) > 3000);
  if (slow || n === 0) console.log(`${id}/${n} load ${loadavg()[0]!.toFixed(1)}: ${laps.join(", ")}`);
  if (o > 4000) console.log(seen.filter((x) => !/consoleAPI|executionContext/.test(x)).slice(0, 60).join("\n"));
  n++;
}
console.log(id, "runs", n);
