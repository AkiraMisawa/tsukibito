import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { ALLOWED, isJudging, pickCalls, type Call, type FakeModel, type FakeOptions } from "./fake-azure.ts";

type Block = { type: string; text?: string; [name: string]: unknown };
type Message = { role: string; content: string | Block[] };
type Body = {
  model: string;
  stream?: boolean;
  system?: Block[];
  messages: Message[];
  tools?: { name: string; input_schema?: object }[];
  output_config?: { effort?: string };
};

type Input = Record<string, unknown>;

/** What the tests call a tool, what Claude Code calls it, and how the input differs */
const TOOLS: [common: string, own: string, translate?: (args: Input) => Input][] = [
  ["bash", "Bash"],
  ["powershell", "PowerShell"],
  ["view", "Read", ({ path }) => ({ file_path: path })],
  ["skill", "Read", ({ skill }) => ({ file_path: `skills/${skill}/SKILL.md` })],
  ["create", "Write", ({ path, file_text }) => ({ file_path: path, content: file_text })],
  [
    "edit",
    "Edit",
    ({ path, old_str, new_str }) => ({ file_path: path, old_string: old_str, new_string: new_str }),
  ],
  ["grep", "Grep"],
  ["glob", "Glob"],
  ["web_fetch", "WebFetch", ({ url }) => ({ url, prompt: "Sum it up" })],
  ["tool_search_tool", "ToolSearch", ({ query }) => ({ query })],
];

/**
 * Pretends to be the Messages API of Claude and streams a fixed reply. Takes the same calls as the
 * fake Azure OpenAI and records the requests in the same form, so that a test fits both.
 */
export async function startFakeClaude(options: FakeOptions): Promise<FakeModel> {
  const { delayMs = 0, until, judge = () => ALLOWED } = options;
  const requests: FakeModel["requests"] = [];
  const judged: FakeModel["judged"] = [];
  const pick = pickCalls(options, withReading);

  const server = createServer(async (req, res) => {
    const text = Buffer.concat(await req.toArray()).toString();
    const body: Body = text ? JSON.parse(text) : {};
    const answer = (status: number, content: object) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(content));
    };
    if (!req.url!.startsWith("/v1/messages")) return answer(200, { data: [] });

    // Claude Code makes some calls of its own, without tools. They are not part of a conversation.
    const isReply = Boolean(body.tools?.length);
    const recorded = { path: req.url!.split("?")[0]!, apiKey: req.headers["x-api-key"], body: toRecord(body) };
    if (isReply) requests.push(recorded as FakeModel["requests"][number]);
    const content = JSON.stringify(recorded.body);
    const isJudge = isJudging(text);
    if (isJudge) judged.push({ model: body.model, text });
    const words = isJudge ? [judge(text)] : options.words;
    if (isJudge) await Promise.all([options.judgeUntil, sleep(options.judgeDelayMs ?? 0, undefined, { ref: false })]);
    if (options.refuse && content.includes(options.refuse)) {
      return answer(400, {
        type: "error",
        error: { type: "invalid_request_error", message: "out of order" },
      });
    }

    if (isReply && options.down?.(content)) {
      res.setHeader("x-should-retry", "false");
      const error = { type: "api_error", message: "Out of service" };
      return answer(503, { type: "error", error });
    }

    if (isReply && options.limited?.(content)) {
      // Otherwise Claude Code tries ten times by itself, for some minutes.
      res.setHeader("x-should-retry", "false");
      const error = { type: "rate_limit_error", message: "Limit reached" };
      return answer(429, { type: "error", error });
    }

    if (!body.model.startsWith("claude-")) {
      const error = { type: "not_found_error", message: `model: ${body.model}` };
      return answer(404, { type: "error", error });
    }

    const next = isReply ? pick(content, recorded.body.input) : undefined;
    const id = `msg_${randomUUID()}`;
    // Claude Code decides from these numbers when a conversation has become too long.
    const input_tokens = options.tokens ?? (content.length > 200_000 ? Math.round(content.length / 4) : 20);
    const usage = { input_tokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 80 };
    const message = { id, type: "message", role: "assistant", model: body.model };
    const stop = { stop_reason: next ? "tool_use" : "end_turn", stop_sequence: null };
    if (!body.stream) {
      const reply = [{ type: "text", text: words.join("") }];
      return answer(200, { ...message, ...stop, content: reply, usage: { ...usage, output_tokens: 5 } });
    }

    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, data: object = {}) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", {
      message: { ...message, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } },
    });
    for (const [index, { name, args }] of (next ?? []).entries()) {
      const block = { type: "tool_use", id: `toolu_${randomUUID()}`, name: ownName(name), input: {} };
      send("content_block_start", { index, content_block: block });
      const partial_json = JSON.stringify(ownInput(name, args as Input));
      send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json } });
      send("content_block_stop", { index });
    }
    if (!next) {
      send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      for (const text of words) {
        if (res.destroyed) return;
        send("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
        await sleep(delayMs);
        await until;
      }
      send("content_block_stop", { index: 0 });
    }
    send("message_delta", { delta: stop, usage: { output_tokens: 5 } });
    send("message_stop");
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    judged,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Claude Code changes only files that the model has read before. */
function withReading(calls: Call[]): Call[][] {
  const reads = calls
    .filter(({ name }) => name === "edit")
    .map(({ by, args }) => ({ by, name: "view", args: { path: (args as Input).path } }));
  return reads.length > 0 ? [reads, calls] : [calls];
}

function ownName(name: string): string {
  const own = TOOLS.find(([common]) => common === name)?.[1];
  return own ?? (name.startsWith("shop-") ? name.replace("shop-", "mcp__shop__") : `mcp__tsukibito__${name}`);
}

function ownInput(name: string, args: Input): Input {
  return TOOLS.find(([common]) => common === name)?.[2]?.(args) ?? args;
}

function commonName(name: string): string {
  const [common] = TOOLS.find(([, own]) => own === name) ?? [];
  return common ?? name.replace(/^mcp__tsukibito__/, "").replace(/^mcp__(\w+?)__/, "$1-");
}

/** The names of the tools that the model can look for, which come one per line */
const DEFERRED_TOOLS = /(deferred tools .*?before calling them:\n)((?:\w+\n)+)/s;

/** A request in the form of the Responses API of OpenAI. Parts without a counterpart stay as they are. */
function toRecord({ model, system = [], messages = [], tools = [], output_config }: Body) {
  return {
    model,
    instructions: system.map(({ text }) => text).join("\n"),
    // The last one only stands for the tools that the model can look for.
    tools: tools
      .filter(({ name }) => name !== "DeferredToolPlaceholder")
      .map(({ name, ...tool }) => ({ ...tool, name: commonName(name) })),
    reasoning: output_config,
    input: messages.flatMap(({ role, content }) =>
      (typeof content === "string" ? [{ type: "text", text: content }] : content).map((block) => {
        if (block.type === "tool_result") {
          const result = block.content as string | Block[];
          const output = typeof result === "string" ? result : result.map(({ text, ...other }) => text ?? JSON.stringify(other)).join("\n");
          return { type: "function_call_output", output };
        }
        if (block.type === "image") {
          const { media_type, data } = block.source as { media_type: string; data: string };
          return { role, content: [{ type: "input_image", image_url: `data:${media_type};base64,${data}` }] };
        }
        const text = block.text?.replace(DEFERRED_TOOLS, (_, start: string, names: string) => {
          return start + names.replace(/.+/g, (name) => `- "${commonName(name)}"`);
        });
        return { role, content: [text === undefined ? block : { ...block, text }] };
      }),
    ),
  };
}
