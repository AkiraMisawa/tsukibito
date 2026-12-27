import { appendFileSync } from "node:fs";
import { CopilotSession } from "@github/copilot-sdk";

const file = process.env.PROBE_LOG;
export const note = (text: string) => file && appendFileSync(file, `${Date.now() % 1e6} ${text}\n`);

const BORING = /streaming_delta|_delta|usage|tools_updated|skills_loaded|title|background_tasks/;

/** Logs what the app and the runtime say to each other. */
export function watchRuntime(client: any): void {
  const { connection } = client;
  const send = connection.sendRequest.bind(connection);
  let calls = 0;
  connection.sendRequest = (method: string, params: any, ...rest: unknown[]) => {
    if (!/abort|detach|resume|send|Permission|create/.test(method)) return send(method, params, ...rest);
    const call = ++calls;
    const { requestId, result, prompt, sessionId } = params ?? {};
    note(`> ${call} ${method} ${sessionId?.slice(0, 4)} ${requestId ?? ""} ${JSON.stringify(result) ?? ""} ${JSON.stringify(prompt)?.slice(0, 80) ?? ""}`);
    const late = Number(process.env.LATE ?? 0);
    const isLate = late > 0 && /handlePending/.test(method);
    const reply = isLate
      ? new Promise((r) => setTimeout(r, late)).then(() => (note(`  ${call} goes out now`), send(method, params, ...rest)))
      : send(method, params, ...rest);
    reply.then(
      () => note(`< ${call} ${method}`),
      (error: Error) => note(`< ${call} ${method} FAILED ${error.message}`),
    );
    return reply;
  };
  const ids = new WeakMap<object, number>();
  let sessions = 0;
  const prototype = CopilotSession.prototype as any;
  if (prototype.probed) return;
  prototype.probed = true;
  const dispatch = prototype._dispatchEvent;
  prototype._dispatchEvent = function (event: any) {
    if (!ids.has(this)) ids.set(this, ++sessions);
    if (!BORING.test(event.type)) {
      const { requestId, toolCallId, permissionRequest, reason, aborted, result, error } = event.data ?? {};
      const more = { requestId, toolCallId: toolCallId ?? permissionRequest?.toolCallId, reason, aborted, result, error };
      note(`. ${this.sessionId.slice(0, 4)}#${ids.get(this)} ${event.type} ${JSON.stringify(more)}`);
    }
    return dispatch.call(this, event);
  };
}
