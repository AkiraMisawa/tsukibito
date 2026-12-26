import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

type Request = { path: string; apiKey: string | undefined; body: { model: string; input: unknown[] } };

export type FakeAzure = {
  url: string;
  requests: Request[];
  close: () => void;
};

type Call = {
  name: string;
  args: object;
  /** Only for requests that contain this text. For any request when omitted */
  by?: string;
};

type Options = {
  words: string[];
  delayMs?: number;
  port?: number;
  /** Tools to call one by one before replying */
  calls?: Call[];
};

/** Pretends to be the Responses API of Azure OpenAI and streams a fixed reply. */
export async function startFakeAzure(options: Options): Promise<FakeAzure> {
  const { words, delayMs = 0, port = 0 } = options;
  const requests: Request[] = [];
  const calls = [...(options.calls ?? [])];

  const server = createServer(async (req, res) => {
    const body = JSON.parse(Buffer.concat(await req.toArray()).toString());
    requests.push({ path: req.url!, apiKey: req.headers["api-key"] as string, body });

    let sequence_number = 0;
    const send = (type: string, data: object) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence_number++, ...data })}\n\n`);

    const response = { id: "resp", object: "response", created_at: 0, model: body.model, output: [] };
    const place = { item_id: "msg", output_index: 0, content_index: 0 };
    const text = words.join("");
    const content = [{ type: "output_text", text, annotations: [] }];
    const item = { id: "msg", type: "message", role: "assistant", status: "completed", content };
    const usage = {
      input_tokens: 100,
      output_tokens: 5,
      total_tokens: 105,
      input_tokens_details: { cached_tokens: 80 },
      output_tokens_details: { reasoning_tokens: 0 },
    };

    res.writeHead(200, { "content-type": "text/event-stream" });
    send("response.created", { response: { ...response, status: "in_progress" } });
    const index = calls.findIndex(({ by }) => !by || JSON.stringify(body).includes(by));
    const [next] = index === -1 ? [] : calls.splice(index, 1);
    if (next) {
      const args = JSON.stringify(next.args);
      const call = {
        id: `fc_${requests.length}`,
        type: "function_call",
        call_id: `call_${requests.length}`,
        name: next.name,
        arguments: args,
        status: "completed",
      };
      const added = { ...call, arguments: "", status: "in_progress" };
      send("response.output_item.added", { output_index: 0, item: added });
      send("response.function_call_arguments.done", {
        item_id: call.id,
        output_index: 0,
        arguments: args,
      });
      send("response.output_item.done", { output_index: 0, item: call });
      send("response.completed", {
        response: { ...response, status: "completed", output: [call], usage },
      });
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
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
