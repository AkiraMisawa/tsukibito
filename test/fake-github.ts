import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { onTestFinished, vi } from "vitest";
import { write } from "./folders.ts";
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
  write("copilot/config.json", JSON.stringify(content));
}

/**
 * Pretends to be GitHub until the test ends, for whoever is signed in with "token of <login>".
 * Returns the requests. Call this before the app starts.
 */
export async function startFakeGitHub(): Promise<{ path: string; token: string }[]> {
  const requests: { path: string; token: string }[] = [];
  const server = createServer(async (req, res) => {
    const path = req.url!;
    const token = req.headers.authorization?.replace("Bearer ", "") ?? "";
    requests.push({ path, token });
    const body = Buffer.concat(await req.toArray()).toString();
    const login = token.replace("token of ", "");
    const { id, method, params } = path.startsWith("/mcp") ? JSON.parse(body) : {};
    const answer = path.startsWith("/mcp")
      ? { jsonrpc: "2.0", id, result: answerMcp({ method, params }, "search_code") }
      : path === "/copilot_internal/user"
        ? { login, chat_enabled: true, is_mcp_enabled: true, endpoints: { api: url } }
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
