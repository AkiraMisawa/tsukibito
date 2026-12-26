import type {
  ChatEvent,
  ChatSummary,
  Decision,
  Expert,
  Models,
  UploadedFile,
} from "../shared/chat.ts";

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
  throw new Error(body?.error ?? `サーバーがエラーを返しました (${response.status})`);
}

function post(path: string, body: unknown): Promise<Response> {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function fetchModels(): Promise<Models> {
  return (await request("/api/models")).json();
}

export async function fetchExperts(): Promise<Expert[]> {
  return (await request("/api/experts")).json();
}

/** 会話の一覧。queryがあれば、その言葉を含むものだけを返す。 */
export async function fetchChats(query = ""): Promise<ChatSummary[]> {
  return (await request(`/api/chats?${new URLSearchParams({ q: query })}`)).json();
}

export async function deleteChat(chatId: string): Promise<void> {
  await request(`/api/chats/${chatId}`, { method: "DELETE" });
}

/** 会話を作り、idを返す。expertを渡すと、その専門家と直接話す会話になる。 */
export async function createChat(model: string, expert?: string): Promise<string> {
  const { id } = await (await post("/api/chats", { model, expert })).json();
  return id;
}

export async function finishRequest(chatId: string): Promise<void> {
  await post(`/api/chats/${chatId}/finish`, {});
}

export async function sendMessage(
  chatId: string,
  text: string,
  model: string,
  files: File[],
): Promise<void> {
  await post(`/api/chats/${chatId}/messages`, {
    text,
    model,
    files: await Promise.all(files.map(encode)),
  });
}

function encode(file: File): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // 空のファイルでは「data:」だけになり、カンマがない。
      const [, data = ""] = (reader.result as string).split(",");
      resolve({ name: file.name, data });
    };
    reader.onerror = () => reject(new Error(`${file.name} を読めませんでした`));
    reader.readAsDataURL(file);
  });
}

export async function answerApproval(
  chatId: string,
  approvalId: string,
  decision: Decision,
): Promise<void> {
  await post(`/api/chats/${chatId}/approvals/${approvalId}`, { decision });
}

export async function stopChat(chatId: string): Promise<void> {
  await post(`/api/chats/${chatId}/stop`, {});
}

/** 会話の変化を受け取り続ける。切れたときはブラウザがつなぎ直し、最新の状態が届く。 */
export function watchChat(
  chatId: string,
  onEvent: (event: ChatEvent) => void,
  onMissing: () => void,
): () => void {
  const source = new EventSource(`/api/chats/${chatId}/events`);
  source.onmessage = (message) => onEvent(JSON.parse(message.data));
  source.onerror = () => {
    // 404などで断られたときだけCLOSEDになる。通信の切断なら自動でつなぎ直される。
    if (source.readyState === EventSource.CLOSED) onMissing();
  };
  return () => source.close();
}
