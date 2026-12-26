import { defineTool, type Tool, type ToolInvocation } from "@github/copilot-sdk";
import { z } from "zod";
import type { Agent } from "./agent.ts";
import { draftFiles, draftSchema } from "./experts.ts";

const MAX_FOUND = 10;
const MAX_TEXT_LENGTH = 6000;

const askSchema = z.strictObject({
  expert: z.string().describe("専門家のid"),
  title: z.string().min(1).describe("一覧に出す、依頼の短い題名。続きを頼むときは元の題名"),
  message: z
    .string()
    .min(1)
    .describe("依頼の内容。専門家はこの会話を見られないので、必要な前提をすべて書く"),
  request: z.string().optional().describe("前の依頼の続きを頼むときの、その依頼のid"),
});

/** まとめ役のtsukibitoだけが使うツール */
export function managerTools(agent: Agent): Tool[] {
  return [
    tool(
      "ask_expert",
      "専門家に仕事を頼み、返事を待つ。依頼1件ごとに別の会話になる",
      askSchema,
      (request, { sessionId, toolCallId, signal }) =>
        agent.askExpert(request, { chatId: sessionId, callId: toolCallId }, signal),
    ),
    tool(
      "save_expert",
      "新しい専門家のフォルダーを作る。中身を利用者が確かめ、許可したときだけ保存される",
      draftSchema,
      async (draft, { sessionId }) => {
        agent.experts.check(draft);
        const files = draftFiles(draft);
        const allowed = await agent.confirm(sessionId, {
          text: `専門家「${draft.name}」を作ってもいいですか?`,
          content: files.map(({ path, content }) => `■ ${path}\n${content}`).join("\n"),
        });
        if (!allowed) return "利用者が断りました。直したい点を聞いてください";
        agent.experts.add(draft.id, files);
        return `作りました。ask_expert で「${draft.id}」に頼めます`;
      },
    ),
    ...requestTools(agent),
  ];
}

export function expertTools(agent: Agent, expert: string): Tool[] {
  return [
    tool(
      "finish_request",
      "今の依頼を完了にし、一覧に出す結論を残す",
      z.strictObject({ conclusion: z.string().min(1).describe("一行の結論") }),
      ({ conclusion }, { sessionId }) => {
        agent.finishRequest(sessionId, conclusion);
        return "完了にしました";
      },
    ),
    ...requestTools(agent, expert),
  ];
}

/** 過去の依頼を調べるツール。expertを渡すと、その専門家への依頼だけになる。 */
function requestTools(agent: Agent, expert?: string): Tool[] {
  return [
    tool(
      "find_requests",
      "専門家への過去の依頼を、結論とともに新しい順に探す",
      z.strictObject({
        words: z.string().describe("探す言葉。空白で区切るとすべてを含むものになり、空なら最近の依頼になる"),
      }),
      async ({ words }, { sessionId }) => {
        const chats = await agent.chats(words);
        const found = chats
          .filter(({ id, request }) => request && id !== sessionId)
          .filter(({ request }) => !expert || request!.expert === expert)
          .slice(0, MAX_FOUND)
          .map(({ id, title, updatedAt, excerpt, request }) => {
            const { expert, state, conclusion } = request!;
            return { id, expert, title, updatedAt, state, conclusion, excerpt };
          });
        return found.length > 0 ? JSON.stringify(found) : "見つかりませんでした";
      },
    ),
    tool(
      "read_request",
      "過去の依頼のやり取りを読む。結論だけで足りないときに使う",
      z.strictObject({ id: z.string() }),
      async ({ id }) => {
        const record = agent.requests.get(id);
        if (!record || (expert && record.expert !== expert)) {
          throw new Error("その依頼はありません");
        }
        const messages = await agent.history.read(id);
        const text = messages
          .map((message) => `[${message.role === "user" ? "依頼" : "返事"}]\n${message.text}`)
          .join("\n\n");
        // 結論は後ろにあるので、長いときは前を削る。
        return text.length > MAX_TEXT_LENGTH ? `(前を省略)\n${text.slice(-MAX_TEXT_LENGTH)}` : text;
      },
    ),
  ];
}

function tool<T extends z.ZodType>(
  name: string,
  description: string,
  parameters: T,
  run: (input: z.infer<T>, invocation: ToolInvocation) => Promise<string> | string,
): Tool {
  return defineTool(name, {
    description,
    parameters: z.toJSONSchema(parameters, { io: "input" }),
    // 確認が要るものは、それぞれの中で尋ねる。
    skipPermission: true,
    defer: "never",
    handler: async (input, invocation) => {
      const parsed = parameters.safeParse(input);
      if (!parsed.success) return `失敗しました: ${z.prettifyError(parsed.error)}`;
      try {
        return await run(parsed.data, invocation);
      } catch (error) {
        // 例外のままだと、SDKは理由をモデルに伝えない。
        return `失敗しました: ${(error as Error).message}`;
      }
    },
  }) as Tool;
}
