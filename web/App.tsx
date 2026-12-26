import { useEffect, useReducer, useState } from "react";
import { applyChatEvent, emptyChat, type Models } from "../shared/chat.ts";
import {
  answerApproval,
  createChat,
  fetchModels,
  sendMessage,
  stopChat,
  watchChat,
} from "./api.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { Composer } from "./Composer.tsx";
import { Messages } from "./Messages.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { Sidebar } from "./Sidebar.tsx";

const chatIdFromUrl = () => location.hash.slice(1) || null;

export function App() {
  const [models, setModels] = useState<Models | null>(null);
  const [chatId, setChatId] = useState(chatIdFromUrl);
  const [chat, dispatch] = useReducer(applyChatEvent, emptyChat);
  /** 画面で選び直したモデル。次に送るときから使う */
  const [picked, setPicked] = useState<string | null>(null);
  /** 狭い画面で履歴を開いているかどうか。広い画面ではいつも見えている */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const report = (error: unknown) => setProblem((error as Error).message);

  useEffect(() => {
    fetchModels().then(setModels, report);
    const onHashChange = () => setChatId(chatIdFromUrl());
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    dispatch({ type: "snapshot", state: emptyChat });
    setPicked(null);
    setProblem(null);
    if (!chatId) return;
    return watchChat(chatId, dispatch, () => setProblem("この会話を開けませんでした"));
  }, [chatId]);

  const options = models?.options ?? [];
  const wanted = picked ?? chat.model;
  const model = (options.find(({ id }) => id === wanted) ?? options[0])?.id;

  /** 送れたらtrueを返す。会話がまだなければ、ここで作る。 */
  async function send(text: string, files: File[]): Promise<boolean> {
    if (!model) return false;
    setProblem(null);
    try {
      const id = chatId ?? (await createChat(model));
      await sendMessage(id, text, model, files);
      if (chatId) setPicked(null);
      else location.hash = id;
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  const error = problem ?? chat.error;
  const working = chat.running && chat.approvals.length === 0;
  const activity = working ? (chat.activity ?? "作業中") : null;

  return (
    <div className={historyOpen ? "app history-open" : "app"}>
      <header>
        <h1>tsukibito</h1>
        <button
          type="button"
          className="quiet history-toggle"
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen(!historyOpen)}
        >
          履歴
        </button>
      </header>

      <Sidebar
        currentId={chatId}
        revision={`${chatId} ${chat.running}`}
        onError={report}
        onNavigate={() => setHistoryOpen(false)}
      />

      <Messages messages={chat.messages} activity={activity} />

      <footer>
        {chat.approvals.map((approval) => (
          <ApprovalCard
            key={approval.id}
            approval={approval}
            onAnswer={(decision) =>
              chatId && answerApproval(chatId, approval.id, decision).catch(report)
            }
          />
        ))}
        {models && options.length === 0 && (
          <p className="notice">
            使えるモデルがありません。README.md の手順でGitHubにログインするか、Azure
            OpenAIを設定してください。
          </p>
        )}
        {models?.copilotProblem && (
          <p className="notice">GitHub Copilotを使えません: {models.copilotProblem}</p>
        )}
        {Object.entries(chat.brokenServers).map(([name, reason]) => (
          <p key={name} className="notice">
            MCPサーバー {name} につながりません: {reason}
          </p>
        ))}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <Composer
          key={chatId}
          running={chat.running}
          disabled={!model}
          onSend={send}
          onStop={() => chatId && stopChat(chatId).catch(report)}
        >
          <ModelPicker options={options} value={model} onChange={setPicked} />
          {models?.copilotAccount && (
            <span className="account">Copilot: {models.copilotAccount}</span>
          )}
        </Composer>
      </footer>
    </div>
  );
}
