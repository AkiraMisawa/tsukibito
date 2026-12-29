import {
  CopilotRequestHandler,
  CopilotWebSocketForwarder,
  type CopilotRequestContext,
  type CopilotWebSocketHandler,
} from "@microsoft/copilot-sdk";
import type { EngineHooks } from "../engine.ts";
import { readBody } from "../requestBody.ts";

type Hide = EngineHooks["hide"];

/**
 * Every request to a model passes here on its way out, whether to GitHub or to Azure OpenAI. The
 * hooks of the SDK for the results of tools miss those that report a mistake.
 */
export class Door extends CopilotRequestHandler {
  readonly #hide: Hide;

  constructor(hide: Hide) {
    super();
    this.#hide = hide;
  }

  protected override async sendRequest(request: Request, context: CopilotRequestContext): Promise<Response> {
    if (!request.body) return super.sendRequest(request, context);
    const headers = new Headers(request.headers);
    const text = readBody(await request.bytes(), headers.get("content-encoding"));
    for (const name of ["content-encoding", "content-length"]) headers.delete(name);
    const body = await this.#hide(context.sessionId ?? null, text);
    const { url, method, signal } = request;
    return super.sendRequest(new Request(url, { method, headers, body, signal }), context);
  }

  protected override async openWebSocket(context: CopilotRequestContext): Promise<CopilotWebSocketHandler> {
    return new SocketDoor(context, this.#hide);
  }
}

/** Some models of Copilot get the messages through one connection that stays open. */
class SocketDoor extends CopilotWebSocketForwarder {
  readonly #hide: Hide;

  constructor(context: CopilotRequestContext, hide: Hide) {
    super(context);
    this.#hide = hide;
  }

  override async sendRequestMessage(data: string | Uint8Array): Promise<void> {
    const text = typeof data === "string" ? data : Buffer.from(data).toString();
    super.sendRequestMessage(await this.#hide(this.context.sessionId ?? null, text));
  }
}
