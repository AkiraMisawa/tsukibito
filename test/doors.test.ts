import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { brotliCompressSync, deflateSync, gzipSync, zstdCompressSync } from "node:zlib";
import { CopilotClient, RuntimeConnection } from "@microsoft/copilot-sdk";
import { expect, onTestFinished, test, vi } from "vitest";
import { WebSocketServer } from "ws";
import { Door as ClaudeDoor } from "../server/claude/door.ts";
import { Door as CopilotDoor } from "../server/copilot/door.ts";
import { readBody } from "../server/requestBody.ts";
import { home } from "./harness.ts";

const hide = async (chatId: string | null, body: string) => body.replaceAll("secret", `hidden from ${chatId}`);

/** Starts a server until the test ends, and returns its address. */
async function serve(listener?: RequestListener) {
  const server = createServer(listener).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/** Opens the door in front of a made-up API of Claude. */
async function openDoor(listener: RequestListener) {
  const { server, url } = await serve(listener);
  const door = await ClaudeDoor.open(hide, `${url}/`);
  onTestFinished(() => door.close());
  return { server, door, address: door.addressFor("chat-1") };
}

test("only the secrets change on the way to Claude", { tags: ["SAFE-13"] }, async () => {
  const got: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = [];
  const { address } = await openDoor(async (req, res) => {
    got.push({ method: req.method!, url: req.url!, headers: req.headers, body: await text(req) });
    res.writeHead(400, "Bad Request", { "request-id": "r1", "content-type": "application/json" });
    res.end('{"type":"error"}');
  });
  const headers = { "x-api-key": "k", "anthropic-beta": "a,b", "content-type": "application/json" };
  const answer = await fetch(`${address}/v1/messages?beta=true`, {
    method: "POST",
    headers: { ...headers, "content-encoding": "gzip" },
    body: gzipSync('{ "text": "a secret" }'),
  });
  // Claude Code answers some mistakes itself, so it has to see them as they are.
  expect([answer.status, answer.headers.get("request-id")]).toEqual([400, "r1"]);
  expect(await answer.text()).toBe('{"type":"error"}');
  expect(got[0]).toMatchObject({ method: "POST", url: "/v1/messages?beta=true", headers });
  expect(got[0]!.body).toBe('{ "text": "a hidden from chat-1" }');
  expect(got[0]!.headers).not.toHaveProperty("content-encoding");

  await fetch(`${address}/api/hello`, { method: "HEAD" });
  expect(got[1]).toMatchObject({ method: "HEAD", url: "/api/hello", body: "" });
});

test("a reply of Claude arrives while it is written, and ends with its reader", { tags: ["SAFE-13"] }, async () => {
  const ended = vi.fn();
  const { address } = await openDoor((_, res) => {
    res.on("close", ended);
    res.writeHead(200, { "content-type": "text/event-stream" }).write("first");
  });
  const reading = new AbortController();
  const { body } = await fetch(`${address}/v1/messages`, { method: "POST", body: "{}", signal: reading.signal });
  const { value } = await body!.getReader().read();
  expect(Buffer.from(value!).toString()).toBe("first");
  expect(ended).not.toHaveBeenCalled();
  reading.abort();
  await vi.waitFor(() => expect(ended).toHaveBeenCalled());
});

test("the way to Claude is open for this app only, and says when Claude can't be reached", { tags: ["SAFE-13"] }, async () => {
  const listener = vi.fn();
  const { server, address } = await openDoor(listener);
  expect((await fetch(address.replace(/\/\w+\/chat-1$/, "/guess/chat-1/v1/messages"))).status).toBe(403);
  // Nobody could look for secrets in this one.
  const unknown = { method: "POST", headers: { "content-encoding": "compress" }, body: "secret" };
  expect((await fetch(`${address}/v1/messages`, unknown)).status).toBe(502);
  expect(listener).not.toHaveBeenCalled();

  server.close();
  await once(server, "close");
  const answer = await fetch(`${address}/v1/messages`, { method: "POST", body: "{}" });
  expect(answer.status).toBe(502);
  expect(await answer.json()).toMatchObject({ type: "error", error: { message: expect.stringMatching(/ECONNREFUSED/) } });
});

test("reads requests in every form that the SDKs use", { tags: ["SAFE-13"] }, () => {
  const forms = { gzip: gzipSync, deflate: deflateSync, br: brotliCompressSync, zstd: zstdCompressSync };
  for (const [name, compress] of Object.entries(forms)) expect(readBody(compress("text"), name)).toBe("text");
  for (const name of ["identity", null, undefined]) expect(readBody(Buffer.from("text"), name)).toBe("text");
  expect(() => readBody(Buffer.from("text"), "unknown")).toThrow("unknown");
});

test("hides secrets from the models of Copilot that keep a connection open", { tags: ["SAFE-13"] }, async () => {
  const { server, url } = await serve();
  const got: string[] = [];
  new WebSocketServer({ server }).on("connection", (socket) => {
    socket.on("message", (data) => {
      got.push(String(data));
      const place = { item_id: "m", output_index: 0, content_index: 0 };
      const content = [{ type: "output_text", text: "Certainly", annotations: [] }];
      const item = { id: "m", type: "message", role: "assistant", status: "completed", content };
      const response = { id: "r", object: "response", created_at: 0, model: "gpt-x", status: "completed", output: [item] };
      const events = [
        { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
        { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
        { type: "response.output_text.delta", ...place, delta: "Certainly" },
        { type: "response.output_item.done", output_index: 0, item },
        { type: "response.completed", response },
      ];
      for (const [sequence_number, event] of events.entries()) {
        socket.send(JSON.stringify({ ...event, sequence_number }));
      }
    });
  });
  const client = new CopilotClient({
    mode: "empty",
    runtime: RuntimeConnection.forSpawnedStdio({
      baseDirectory: join(home, "copilot"),
      workingDirectory: home,
    }),
    models: { requestHandler: new CopilotDoor(hide) },
  });
  const session = await client.createSession({
    sessionId: "chat-1",
    model: "fake/gpt-x",
    tools: { availableTools: [] },
    inference: {
      providers: [{ name: "fake", type: "openai", baseUrl: url, apiKey: "k", wireApi: "responses", transport: "websockets" }],
      models: [{ id: "gpt-x", provider: "fake" }],
    },
    permissions: { onRequest: () => ({ kind: "reject" }) },
  });
  // Windows can't remove the folder of the test while the client runs in it.
  const reply = await session.sendAndWait("a secret").finally(() => client.stop());
  expect(reply?.data.content).toBe("Certainly");
  expect(got.join()).toContain("a hidden from chat-1");
  expect(got.join()).not.toContain("secret");
});
