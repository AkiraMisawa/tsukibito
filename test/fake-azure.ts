import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { CONSENT } from "../server/consent.ts";
import { CORRECTING } from "../server/corrections.ts";
import { COMMAND_JUDGE, JUDGE } from "../server/judge.ts";
import { NAMING } from "../server/naming.ts";
import { SENT_BACK } from "../server/conditions.ts";

type Request = { path: string; apiKey: string | undefined; body: { model: string; input: unknown[] } };

export type FakeModel = {
  url: string;
  requests: Request[];
  /** What the judge was asked, or whoever finds a title or reads an answer, which isn't part of a conversation */
  judged: { model: string; text: string }[];
  close: () => void;
};

export type Call = {
  name: string;
  /** "{Note}" in a step of use_browser stands for the number that the page has for this field. */
  args: object;
  /** Only for requests that contain this text. For any request when omitted */
  by?: string;
};

export type FakeOptions = {
  words: string[];
  delayMs?: number;
  /** What the words after the first one wait for, so that no test depends on how long something takes */
  until?: Promise<void>;
  /** How many tokens it says it has got */
  tokens?: number;
  port?: number;
  /** Tools to call one by one before replying. Those in a list are called at the same time. */
  calls?: (Call | Call[])[];
  /** Whether it calls propose_change once more when that comes back. It does when omitted */
  insists?: boolean;
  /** Refuses the requests that contain this text. */
  refuse?: string;
  /** What the judge answers, or whoever finds a title, reads an answer or corrects a diagram. Allows everything when omitted */
  judge?: (text: string) => string;
  /** How long it thinks */
  judgeDelayMs?: number;
  /** What it waits for */
  judgeUntil?: Promise<void>;
  /** Whether a usage limit refuses a request, by its content */
  limited?: (content: string) => boolean;
  /** Whether the service fails for a request, by its content */
  down?: (content: string) => boolean;
};

/** Whether a request is a question to the judge, for a title, what an answer means, or how to correct a diagram */
export const isJudging = (request: string) =>
  [JUDGE, COMMAND_JUDGE, NAMING, CONSENT, CORRECTING].some((text) => request.includes(text.slice(0, text.indexOf("\n"))));

/** Holds for pages and tools, and for commands */
export const ALLOWED = JSON.stringify({ allow: true, decision: "allow", reason: "You have asked for it" });

/**
 * The next calls of a fake model. A change that nobody has verified comes back to it. It then insists,
 * because most tests are about something else, unless `insists` is false.
 */
export function pickCalls({ calls = [], insists = true }: FakeOptions, each = (calls: Call[]): Call[][] => [calls]) {
  const waiting = calls.map((call) => [call].flat()).flatMap(each);
  let proposed: Call | undefined;
  return (request: string, input: unknown): Call[] | undefined => {
    const results = (Array.isArray(input) ? input : []).filter(({ type }) => type === "function_call_output");
    if (insists && proposed && JSON.stringify(results.at(-1) ?? "").includes(SENT_BACK)) return [proposed];
    const index = waiting.findIndex(([call]) => !call!.by || request.includes(call!.by));
    const [next] = index === -1 ? [] : waiting.splice(index, 1);
    proposed = next?.find(({ name }) => name === "propose_change") ?? proposed;
    return next?.map((call) => (call.name === "use_browser" ? { ...call, args: withNumbers(call.args, request) } : call));
  };
}

function withNumbers(args: object, request: string): object {
  const text = JSON.stringify(args).replace(/\{(\w+)\}/g, (written, name) => {
    const found = [...request.matchAll(new RegExp(`\\[(\\d+)\\] \\w+ \\\\+"${name}\\\\+"`, "g"))];
    return found.at(-1)?.[1] ?? written;
  });
  return JSON.parse(text);
}

/** Pretends to be the Responses API of Azure OpenAI and streams a fixed reply. */
export async function startFakeAzure(options: FakeOptions): Promise<FakeModel> {
  const { delayMs = 0, until, port = 0, judge = () => ALLOWED } = options;
  const requests: Request[] = [];
  const judged: FakeModel["judged"] = [];
  const pick = pickCalls(options);

  const server = createServer(async (req, res) => {
    const body = JSON.parse(Buffer.concat(await req.toArray()).toString());
    const whole = JSON.stringify(body);
    const isReply = !isJudging(whole);
    if (isReply) requests.push({ path: req.url!, apiKey: req.headers["api-key"] as string, body });
    else judged.push({ model: body.model, text: whole });
    const words = isReply ? options.words : [judge(whole)];
    if (!isReply) await Promise.all([options.judgeUntil, sleep(options.judgeDelayMs ?? 0, undefined, { ref: false })]);

    if (options.refuse && whole.includes(options.refuse)) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "bad_request", message: "out of order" } }));
      return;
    }

    if (isReply && options.down?.(whole)) {
      // The SDK tries five more times by itself.
      res.writeHead(503, { "content-type": "application/json", "retry-after": "0" });
      res.end(JSON.stringify({ error: { code: "unavailable", message: "Out of service" } }));
      return;
    }

    if (options.limited?.(JSON.stringify(body))) {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "0" });
      res.end(JSON.stringify({ error: { code: "too_many_requests", message: "Limit reached" } }));
      return;
    }

    let sequence_number = 0;
    const send = (type: string, data: object) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence_number++, ...data })}\n\n`);

    const response = { id: "resp", object: "response", created_at: 0, model: body.model, output: [] };
    const place = { item_id: "msg", output_index: 0, content_index: 0 };
    const text = words.join("");
    const content = [{ type: "output_text", text, annotations: [] }];
    const item = { id: "msg", type: "message", role: "assistant", status: "completed", content };
    const usage = {
      input_tokens: options.tokens ?? 100,
      output_tokens: 5,
      total_tokens: (options.tokens ?? 100) + 5,
      input_tokens_details: { cached_tokens: 80 },
      output_tokens_details: { reasoning_tokens: 0 },
    };

    res.writeHead(200, { "content-type": "text/event-stream" });
    send("response.created", { response: { ...response, status: "in_progress" } });
    const next = isReply ? pick(whole, body.input) : undefined;
    if (next) {
      const output = next.map(({ name, args }, output_index) => {
        const number = `${requests.length}_${output_index}`;
        // A patch is sent as it is, and everything else as JSON.
        const [type, field, input] =
          "patch" in args
            ? ["custom_tool_call", "input", args.patch]
            : ["function_call", "arguments", JSON.stringify(args)];
        const call = { id: `fc_${number}`, type, call_id: `call_${number}`, name, status: "completed" };
        const added = { ...call, [field]: "", status: "in_progress" };
        send("response.output_item.added", { output_index, item: added });
        const event = field === "input" ? "custom_tool_call_input" : "function_call_arguments";
        send(`response.${event}.done`, { item_id: call.id, output_index, [field]: input });
        const item = { ...call, [field]: input };
        send("response.output_item.done", { output_index, item });
        return item;
      });
      send("response.completed", { response: { ...response, status: "completed", output, usage } });
      res.end();
      return;
    }

    send("response.output_item.added", {
      output_index: 0,
      item: { ...item, status: "in_progress", content: [] },
    });
    send("response.content_part.added", { ...place, part: { ...content[0], text: "" } });
    for (const delta of words) {
      if (res.destroyed) return;
      send("response.output_text.delta", { ...place, delta });
      await sleep(delayMs);
      await until;
    }
    send("response.output_text.done", { ...place, text });
    send("response.output_item.done", { output_index: 0, item });
    send("response.completed", {
      response: { ...response, status: "completed", output: [item], usage },
    });
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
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
