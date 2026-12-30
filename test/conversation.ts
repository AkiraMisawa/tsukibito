import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, vi } from "vitest";
import { removeFolder } from "../server/files.ts";

// Keeps what the app and Copilot have just said to each other, and what Claude Code has written into
// its log. A test that runs out of time shows it, because such a test may do so only once, on a
// computer that nobody can look at afterwards.

const CLAUDE_SDK = "@anthropic-ai/claude-agent-sdk";
type ClaudeSdk = typeof import("@anthropic-ai/claude-agent-sdk");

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
const MOST_CHARACTERS = 300;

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
  forgetCopilot();
  return listen.call(this, (message) => {
    note("Copilot", message);
    listener(message);
  });
};
pipes.StreamMessageWriter.prototype.write = function (message) {
  note("The app", message);
  return write.call(this, message);
};

/** The folder with a log for each test, if the tests run with Claude */
const logs = process.env.TEST_ENGINE === "claude" ? mkdtempSync(join(tmpdir(), "claude-code-")) : null;
/** Counts the tests of a file */
let number = 0;
const logFile = () => join(logs!, `${number}.txt`);
afterAll(() => (logs ? removeFolder(logs) : undefined));

/** Called before each test */
export function forgetConversation(): void {
  forgetCopilot();
  if (!logs) return;
  number++;
  vi.doMock(CLAUDE_SDK, async (importOriginal) => {
    const sdk = await importOriginal<ClaudeSdk>();
    const query: ClaudeSdk["query"] = ({ prompt, options }) =>
      sdk.query({ prompt, options: { ...options, debugFile: logFile() } });
    return { ...sdk, query };
  });
}

function forgetCopilot(): void {
  lines = [];
  for (const asked of Object.values(open)) asked.clear();
}

export function describeConversation(): string {
  const waiting = Object.entries(open).map(([side, asked]) => {
    return `${side} has no answer to: ${[...asked.values()].join(", ") || "-"}`;
  });
  const log = logs ? ["The log of Claude Code ends with:", ...lastOf(logFile())] : [];
  return [...waiting, ...lines, ...log].join("\n");
}

function lastOf(file: string): string[] {
  if (!existsSync(file)) return ["(it hasn't begun)"];
  const all = readFileSync(file, "utf8").trimEnd().split("\n");
  return all.slice(-MOST_LINES).map((line) => line.slice(0, MOST_CHARACTERS));
}
