import { createRequire } from "node:module";

// Keeps what the app and Copilot have just said to each other. A test that runs out of time shows it,
// because such a test may do so only once, on a computer that nobody can look at afterwards.

type Message = {
  id?: number | string | null;
  method?: string;
  params?: { sessionId?: string; event?: { type: string } };
  error?: { message: string };
};
type Side = "The app" | "Copilot";
type Pipes = {
  StreamMessageReader: { prototype: { listen(this: unknown, listener: (message: Message) => void): unknown } };
  StreamMessageWriter: { prototype: { write(this: unknown, message: Message): unknown } };
};

const MOST_LINES = 200;

let lines: string[] = [];
/** What each side has asked and got no answer to, by the id of the question */
const open = { "The app": new Map<Message["id"], string>(), Copilot: new Map<Message["id"], string>() };

function note(side: Side, { id, method, params, error }: Message): void {
  const asked = open[side === "Copilot" ? "The app" : "Copilot"];
  const what = method ?? `(answer to ${asked.get(id)})`;
  const about = [params?.sessionId?.slice(0, 8), params?.event?.type, error?.message];
  lines = [...lines, [new Date().toISOString(), `${side}:`, what, ...about].filter(Boolean).join(" ")].slice(-MOST_LINES);
  if (!method) asked.delete(id);
  else if (id !== undefined) open[side].set(id, method);
}

// The SDK brings this module along.
const { resolve } = createRequire(import.meta.url);
const pipes: Pipes = createRequire(resolve("@microsoft/copilot-sdk"))("vscode-jsonrpc/node");
const { listen } = pipes.StreamMessageReader.prototype;
const { write } = pipes.StreamMessageWriter.prototype;
pipes.StreamMessageReader.prototype.listen = function (listener) {
  forgetConversation();
  return listen.call(this, (message) => {
    note("Copilot", message);
    listener(message);
  });
};
pipes.StreamMessageWriter.prototype.write = function (message) {
  note("The app", message);
  return write.call(this, message);
};

export function forgetConversation(): void {
  lines = [];
  for (const asked of Object.values(open)) asked.clear();
}

export function describeConversation(): string {
  const waiting = Object.entries(open).map(([side, asked]) => {
    return `${side} has no answer to: ${[...asked.values()].join(", ") || "-"}`;
  });
  return [...waiting, ...lines].join("\n");
}
