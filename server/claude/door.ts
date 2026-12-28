import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pipeline } from "node:stream/promises";
import type { EngineHooks } from "../engine.ts";
import { readBody } from "../requestBody.ts";

const CLAUDE_API = "https://api.anthropic.com";
/** About one connection or about the form of the body, which is a different one here */
const OWN_HEADERS = new Set([
  ...["host", "connection", "keep-alive", "transfer-encoding", "upgrade", "expect"],
  ...["content-length", "content-encoding", "accept-encoding"],
]);

/**
 * Claude Code talks to this small server instead of the API of Claude, so that every request passes
 * here on its way out. The hooks of the SDK for the results of tools miss those that report a
 * mistake. Everything but the secrets goes through as it is, and Claude Code signs in by itself.
 */
export class Door {
  readonly #server: Server;
  readonly #target: string;
  /** Keeps other programs on this computer out */
  readonly #key = randomBytes(16).toString("hex");
  readonly #hide: EngineHooks["hide"];

  private constructor(target: string, hide: EngineHooks["hide"]) {
    this.#target = target.replace(/\/+$/, "");
    this.#hide = hide;
    this.#server = createServer((request, response) => {
      this.#pass(request, response).catch((error: Error) => {
        if (response.headersSent) return void response.destroy();
        response.writeHead(502, { "content-type": "application/json" });
        const { message } = (error.cause as Error | undefined) ?? error;
        response.end(JSON.stringify({ type: "error", error: { type: "api_error", message } }));
      });
    });
  }

  static async open(hide: EngineHooks["hide"], target = CLAUDE_API): Promise<Door> {
    const door = new Door(target, hide);
    door.#server.listen(0, "127.0.0.1");
    await once(door.#server, "listening");
    return door;
  }

  /** The address of the API for a conversation */
  addressFor(chatId: string): string {
    const { port } = this.#server.address() as AddressInfo;
    return `http://127.0.0.1:${port}/${this.#key}/${chatId}`;
  }

  close(): void {
    this.#server.close();
    this.#server.closeAllConnections();
  }

  async #pass(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const [, key, chatId, path] = /^\/(\w+)\/([\w-]+)(\/.*)$/.exec(request.url!) ?? [];
    if (key !== this.#key) return void response.writeHead(403).end();
    const text = readBody(Buffer.concat(await request.toArray()), request.headers["content-encoding"]);
    const left = new AbortController();
    response.on("close", () => left.abort());
    const answer = await fetch(this.#target + path, {
      method: request.method!,
      headers: { ...headersOf(request), "accept-encoding": "identity" },
      body: text ? await this.#hide(chatId!, text) : null,
      redirect: "manual",
      signal: left.signal,
    });
    for (const [name, value] of answer.headers) {
      if (!OWN_HEADERS.has(name)) response.appendHeader(name, value);
    }
    response.writeHead(answer.status);
    if (!answer.body) return void response.end();
    // Sends the beginning at once. The first part of a reply can take long.
    response.flushHeaders();
    await pipeline(answer.body, response).catch((error) => {
      if (!left.signal.aborted) throw error;
    });
  }
}

function headersOf({ headers }: IncomingMessage): Record<string, string> {
  const passed = Object.entries(headers).filter(([name]) => !OWN_HEADERS.has(name));
  return Object.fromEntries(passed.map(([name, value]) => [name, String(value)]));
}
