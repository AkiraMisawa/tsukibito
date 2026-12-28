import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { onTestFinished, vi } from "vitest";
import { writeText } from "../server/files.ts";
import { home } from "./harness.ts";
import { answerMcp } from "./mcp-answers.ts";

/** Settings with an address of GitHub that doesn't exist, so that made-up accounts stay on this computer */
export const NOWHERE = { copilot: { host: "https://a.invalid" } };

/** Leaves what a sign-in with these accounts leaves. The app reads it at the next start. */
export function signInAs(...logins: string[]): void {
  const { host } = NOWHERE.copilot;
  const users = logins.map((login) => ({ host, login }));
  const tokens = logins.map((login) => [`${host}:${login}`, `token of ${login}`]);
  const content = {
    loggedInUsers: users,
    lastLoggedInUser: users[0],
    storeTokenPlaintext: true,
    copilotTokens: Object.fromEntries(tokens),
  };
  const directory = join(home, "copilot");
  mkdirSync(directory, { recursive: true });
  // Copilot may be reading it, and an empty file breaks off its reply.
  writeText(join(directory, "config.json"), JSON.stringify(content));
}

const MODEL = {
  id: "gpt-x",
  name: "GPT X",
  object: "model",
  vendor: "OpenAI",
  version: "gpt-x",
  preview: false,
  model_picker_enabled: true,
  policy: { state: "enabled", terms: "" },
  capabilities: {
    object: "model_capabilities",
    family: "gpt-x",
    type: "chat",
    tokenizer: "o200k_base",
    limits: { max_context_window_tokens: 200_000, max_prompt_tokens: 100_000, max_output_tokens: 10_000 },
    supports: { streaming: true, tool_calls: true },
  },
};

/** A reply of a model of Copilot, with 100 tokens in and 5 out. `credits` are what it reports. */
function streamReply(credits: number | null): string {
  const chunk = { id: "reply", object: "chat.completion.chunk", created: 0, model: "gpt-x" };
  const usage = {
    prompt_tokens: 100,
    completion_tokens: 5,
    total_tokens: 105,
    prompt_tokens_details: { cached_tokens: 80 },
  };
  const billed = credits === null ? {} : { copilot_usage: { total_nano_aiu: credits * 1e9, token_details: [] } };
  const parts = [
    { ...chunk, choices: [{ index: 0, delta: { role: "assistant", content: "Certainly" }, finish_reason: null }] },
    { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    { ...chunk, choices: [], usage, ...billed },
  ];
  return [...parts.map((part) => JSON.stringify(part)), "[DONE]"].map((data) => `data: ${data}\n\n`).join("");
}

/**
 * Pretends to be GitHub until the test ends, for whoever is signed in with "token of <login>".
 * Every model of Copilot answers "Certainly". `creditsOf` returns the credits for the next reply, or
 * null to leave them out. Returns the requests. Call this before the app starts.
 */
export async function startFakeGitHub(
  creditsOf: () => number | null = () => null,
): Promise<{ path: string; token: string }[]> {
  const requests: { path: string; token: string }[] = [];
  const server = createServer(async (req, res) => {
    const path = req.url!;
    const token = req.headers.authorization?.replace("Bearer ", "") ?? "";
    requests.push({ path, token });
    const body = Buffer.concat(await req.toArray()).toString();
    if (path === "/chat/completions") {
      res.writeHead(200, { "content-type": "text/event-stream" }).end(streamReply(creditsOf()));
      return;
    }
    const login = token.replace("token of ", "");
    const { id, method, params } = path.startsWith("/mcp") ? JSON.parse(body) : {};
    const answer = path.startsWith("/mcp")
      ? { jsonrpc: "2.0", id, result: answerMcp({ method, params }, "search_code") }
      : path === "/copilot_internal/user"
        ? { login, chat_enabled: true, is_mcp_enabled: true, endpoints: { api: url } }
        : path === "/meta"
          ? { models: { data: [MODEL] } }
          : {};
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());

  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubEnv("COPILOT_DEBUG_GITHUB_API_URL", url);
  vi.stubEnv("COPILOT_API_URL", url);
  vi.stubEnv("GITHUB_MCP_URL_OVERRIDE", `${url}/mcp`);
  return requests;
}
