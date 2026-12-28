// Starts a server in the sandbox of the Copilot SDK, and asks it from outside.
import { mkdtempSync, readFileSync, realpathSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { release, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CopilotClient } from "@github/copilot-sdk";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const home = realpathSync(mkdtempSync(join(tmpdir(), "copilot-")));
const client = new CopilotClient({ mode: "empty", baseDirectory: join(home, "base"), workingDirectory: home, env: process.env });
await client.start();
const results = { platform: `${process.platform} ${release()}`, support: await client.rpc.sandbox.getHostSupport() };

const other = createServer((_request, response) => response.end("other"));
await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));

const attempt = async (name, network, enabled = true) => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "copy-")));
  const free = createServer();
  await new Promise((resolve) => free.listen(0, "127.0.0.1", resolve));
  const { port } = free.address();
  await new Promise((resolve) => free.close(resolve));
  writeFileSync(join(directory, "server.mjs"), `
    import { createServer } from "node:http";
    import { connect } from "node:net";
    import { writeFileSync, appendFileSync } from "node:fs";
    const say = (text) => appendFileSync("said.txt", text + "\\n");
    try { writeFileSync(${JSON.stringify(join(home, "outside.txt"))}, "x"); say("writes outside"); } catch (error) { say("write outside " + error.code); }
    const reach = (host, port) => new Promise((resolve) => { const socket = connect({ host, port, timeout: 3000 }, () => { resolve("REACHED"); socket.destroy(); }); socket.on("error", (error) => resolve(error.code)).on("timeout", () => { resolve("timeout"); socket.destroy(); }); });
    createServer((_request, response) => response.end("hello")).on("error", (error) => say("listen " + error.code)).listen(${port}, "127.0.0.1", async () => {
      say("listens");
      say("other server " + (await reach("127.0.0.1", ${other.address().port})));
      say("own server " + (await reach("127.0.0.1", ${port})));
    });`);
  const answer = {};
  try {
    const session = await client.createSession({
      clientName: "trial", availableTools: ["builtin:bash", "builtin:powershell"], workingDirectory: directory, model: "x/x",
      providers: [{ name: "x", type: "openai", baseUrl: "http://127.0.0.1:9/v1", apiKey: "x" }], models: [{ provider: "x", id: "x" }],
      onPermissionRequest: async () => ({ kind: "approve-once" }),
      ...(enabled && { sandboxConfig: { enabled: true, addCurrentWorkingDirectory: false, userPolicy: { filesystem: { readwritePaths: [directory], readonlyPaths: [dirname(process.execPath)] }, network } } }),
    });
    const quoted = process.platform === "win32" ? `& "${process.execPath}" server.mjs` : `"${process.execPath}" server.mjs`;
    const command = `${quoted} > out.txt 2>&1`;
    const how = process.env.HOW ?? "exec";
    if (how === "exec") answer.process = !!(await session.rpc.shell.exec({ command, timeout: 20_000 })).processId;
    else void session.rpc.shell.executeUserRequested({ requestId: "r", command }).then((value) => (answer.ended = value), (error) => (answer.ended = error.message));
    for (let n = 0; n < 60 && !(existsSync(join(directory, "said.txt")) && /own server|listen E/.test(readFileSync(join(directory, "said.txt"), "utf8"))); n++) await wait(200);
    answer.fromOutside = await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(4000) }).then((response) => response.text(), (error) => error.cause?.code ?? error.name);
    for (const file of ["said.txt", "out.txt"]) answer[file] = existsSync(join(directory, file)) ? readFileSync(join(directory, file), "utf8").slice(0, 600) : "missing";
    await session.disconnect();
  } catch (error) {
    answer.error = String(error.message).slice(0, 600);
  }
  results[name] = answer;
};
await attempt("without the sandbox", {}, false);
await attempt("sandbox, no network", { allowOutbound: false, allowLocalNetwork: false });
await attempt("sandbox, this computer", { allowOutbound: false, allowLocalNetwork: true });
await attempt("sandbox, all networks", { allowOutbound: true, allowLocalNetwork: true });
console.log("COPILOT " + JSON.stringify(results, null, 2));
setTimeout(() => process.exit(0), 3000).unref();
await client.stop();
process.exit(0);
