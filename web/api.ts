import type {
  ChatEvent,
  ChatSummary,
  Decision,
  Expert,
  Models,
  UploadedFile,
} from "../shared/chat.ts";
import type { Problem } from "../shared/problems.ts";
import type { Accounts, Settings, SettingsView } from "../shared/settings.ts";
import type { UsageReport } from "../shared/usage.ts";

class RequestError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.code);
    this.problem = problem;
  }
}

export function toProblem(error: unknown): Problem {
  if (error instanceof RequestError) return error.problem;
  return { code: "unexpected", detail: (error as Error).message };
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init).catch(() => {
    throw new RequestError({ code: "no-connection" });
  });
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new RequestError(body?.error ?? { code: "unexpected", detail: `HTTP ${response.status}` });
}

function send(method: "POST" | "PUT", path: string, body: unknown = {}): Promise<Response> {
  return request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function fetchSettings(): Promise<SettingsView> {
  return (await request("/api/settings")).json();
}

export async function saveSettings(settings: Settings): Promise<SettingsView> {
  return (await send("PUT", "/api/settings", settings)).json();
}

export async function fetchAccounts(): Promise<Accounts> {
  return (await request("/api/accounts")).json();
}

/** The answer has the page to open in `signInUrl`. */
export async function startSignIn(): Promise<Accounts> {
  return (await send("POST", "/api/accounts/sign-in")).json();
}

export async function activateAccount(id: string): Promise<void> {
  await send("POST", `/api/accounts/${encodeURIComponent(id)}/use`);
}

export async function signOut(id: string): Promise<void> {
  await request(`/api/accounts/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** `month` is yyyy-mm. */
export async function fetchUsage(month: string): Promise<UsageReport> {
  return (await request(`/api/usage?${new URLSearchParams({ month })}`)).json();
}

export async function fetchModels(): Promise<Models> {
  return (await request("/api/models")).json();
}

export async function fetchExperts(): Promise<Expert[]> {
  return (await request("/api/experts")).json();
}

/** With a query, only the conversations that contain its words. */
export async function fetchChats(query = ""): Promise<ChatSummary[]> {
  return (await request(`/api/chats?${new URLSearchParams({ q: query })}`)).json();
}

export async function deleteChat(chatId: string): Promise<void> {
  await request(`/api/chats/${chatId}`, { method: "DELETE" });
}

/** Creates a conversation, with an expert if one is given, and returns its id. */
export async function createChat(model: string, expert?: string): Promise<string> {
  const { id } = await (await send("POST", "/api/chats", { model, expert })).json();
  return id;
}

export async function finishRequest(chatId: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/finish`);
}

export async function sendMessage(
  chatId: string,
  text: string,
  model: string,
  files: File[],
): Promise<void> {
  await send("POST", `/api/chats/${chatId}/messages`, {
    text,
    model,
    files: await Promise.all(files.map(encode)),
  });
}

function encode(file: File): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // For an empty file the result is only "data:", without a comma.
      const [, data = ""] = (reader.result as string).split(",");
      resolve({ name: file.name, data });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export async function answerApproval(
  chatId: string,
  approvalId: string,
  decision: Decision,
): Promise<void> {
  await send("POST", `/api/chats/${chatId}/approvals/${approvalId}`, { decision });
}

export async function stopChat(chatId: string): Promise<void> {
  await send("POST", `/api/chats/${chatId}/stop`);
}

/** Follows a conversation. After a lost connection the browser connects again and gets the state. */
export function watchChat(
  chatId: string,
  onEvent: (event: ChatEvent) => void,
  onMissing: () => void,
): () => void {
  const source = new EventSource(`/api/chats/${chatId}/events`);
  source.onmessage = (message) => onEvent(JSON.parse(message.data));
  source.onerror = () => {
    // CLOSED means that the server refused, for example with 404. Otherwise the browser retries.
    if (source.readyState === EventSource.CLOSED) onMissing();
  };
  return () => source.close();
}
