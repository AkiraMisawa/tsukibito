import { useEffect, useReducer, useState } from "react";
import { applyChatEvent, emptyChat, type Message, type Models } from "../shared/chat.ts";
import {
  answerApproval,
  createChat,
  deleteChat,
  fetchModels,
  finishRequest,
  sendMessage,
  stopChat,
  watchChat,
} from "./api.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { expertName, StateBadge } from "./ChatList.tsx";
import { Composer } from "./Composer.tsx";
import { ExpertPage } from "./ExpertPage.tsx";
import { HomePage } from "./HomePage.tsx";
import { Messages } from "./Messages.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { chatLink, expertLink, usePlace } from "./place.ts";
import { Sidebar } from "./Sidebar.tsx";
import { UsageLine } from "./UsageLine.tsx";
import { useOverview } from "./useOverview.ts";

const NEW_EXPERT_TEXT = "新しい専門家を作りたい。任せたいのは、";

export function App() {
  const place = usePlace();
  const chatId = place.kind === "chat" ? place.id : null;
  const [models, setModels] = useState<Models | null>(null);
  const [chat, dispatch] = useReducer(applyChatEvent, emptyChat);
  /** 画面で選び直したモデル。次に送るときから使う */
  const [picked, setPicked] = useState<string | null>(null);
  /** 狭い画面で一覧を開いているかどうか。広い画面ではいつも見えている */
  const [listOpen, setListOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const report = (error: unknown) => setProblem((error as Error).message);
  const { overview, reload } = useOverview(report);
  const { chats, experts } = overview ?? { chats: [], experts: [] };

  useEffect(() => {
    fetchModels().then(setModels, report);
  }, []);

  useEffect(() => {
    dispatch({ type: "snapshot", state: emptyChat });
    setPicked(null);
    setProblem(null);
    if (!chatId) return;
    return watchChat(chatId, dispatch, () => setProblem("この会話を開けませんでした"));
  }, [chatId]);

  useEffect(() => void reload().catch(() => {}), [chatId, chat.running]);

  const { title, request } = chats.find(({ id }) => id === chatId) ?? {};
  const expertId = place.kind === "expert" ? place.id : request?.expert;
  const expert = experts.find(({ id }) => id === expertId);

  const options = models?.options ?? [];
  const wanted = picked ?? chat.model ?? expert?.model;
  const model = (options.find(({ id }) => id === wanted) ?? options[0])?.id;

  /** 送れたらtrueを返す。会話がまだなければ、ここで作る。 */
  async function send(text: string, files: File[]): Promise<boolean> {
    if (!model) return false;
    setProblem(null);
    try {
      const id = chatId ?? (await createChat(model, expert?.id));
      await sendMessage(id, text, model, files);
      if (chatId) setPicked(null);
      else location.hash = chatLink(id);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  async function remove(id: string) {
    try {
      await deleteChat(id);
      if (id === chatId) location.hash = "";
      await reload();
    } catch (error) {
      report(error);
    }
  }

  /** この会話から専門家に頼んだ仕事を、進み具合とともに見せる。 */
  function renderRequest({ id, text, requestId }: Message) {
    const asked = chats.find(
      (chat) => chat.id === requestId || chat.request?.askedBy?.callId === id,
    );
    if (!asked?.request) return <span className="request">依頼: {text}</span>;
    const { expert, state, conclusion } = asked.request;
    return (
      <a className="request" href={chatLink(asked.id)}>
        <span>
          <StateBadge state={state} />
          {expertName(experts, expert)}: {text}
        </span>
        {conclusion && <span className="detail">{conclusion}</span>}
      </a>
    );
  }

  const heading = chatId && request && expertId && (
    <div className="heading">
      <a href={expertLink(expertId)}>{expertName(experts, expertId)}</a>
      <StateBadge state={request.state} />
      <span>{title}</span>
      <span className="detail">{request.conclusion}</span>
      {request.state !== "done" && !chat.running && (
        <button
          type="button"
          className="quiet"
          onClick={() => void finishRequest(chatId).then(reload).catch(report)}
        >
          完了にする
        </button>
      )}
    </div>
  );

  /** この会話の確認と、この会話から頼んだ専門家の確認 */
  const approvals = [
    ...chat.approvals.map((approval) => ({ approval, chatId, from: undefined })),
    ...chats
      .filter(({ request }) => chatId && request?.askedBy?.chatId === chatId)
      .flatMap(({ id, request }) =>
        request!.approvals.map((approval) => ({
          approval,
          chatId: id,
          from: expertName(experts, request!.expert),
        })),
      ),
  ];

  const error = problem ?? chat.error;
  const working = chat.running && chat.approvals.length === 0;
  const activity = working ? (chat.activity ?? "作業中") : null;

  return (
    <div className={listOpen ? "app list-open" : "app"}>
      <header>
        <h1>tsukibito</h1>
        <button
          type="button"
          className="quiet list-toggle"
          aria-expanded={listOpen}
          onClick={() => setListOpen(!listOpen)}
        >
          一覧
        </button>
      </header>

      <Sidebar
        overview={{ chats, experts }}
        place={place}
        onDelete={remove}
        onError={report}
        onNavigate={() => setListOpen(false)}
      />

      {place.kind === "expert" && expert ? (
        <ExpertPage key={expert.id} expert={expert} chats={chats} onDelete={remove} />
      ) : chatId ? (
        <Messages
          key={chatId}
          messages={chat.messages}
          activity={activity}
          heading={heading}
          renderRequest={renderRequest}
        />
      ) : (
        <HomePage overview={{ chats, experts }} onDelete={remove} />
      )}

      <footer>
        {approvals.map(({ approval, chatId, from }) => (
          <ApprovalCard
            key={approval.id}
            approval={approval}
            from={from}
            onAnswer={(decision) =>
              void answerApproval(chatId!, approval.id, decision).then(reload).catch(report)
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
          key={location.hash}
          initialText={place.kind === "new-expert" ? NEW_EXPERT_TEXT : ""}
          running={chat.running}
          disabled={!model || (expertId !== undefined && !!expert?.problem)}
          onSend={send}
          onStop={() => chatId && stopChat(chatId).catch(report)}
        >
          <ModelPicker options={options} value={model} onChange={setPicked} />
          {models?.copilotAccount && (
            <span className="account">Copilot: {models.copilotAccount}</span>
          )}
        </Composer>
        {chat.usage.input > 0 && <UsageLine usage={chat.usage} />}
      </footer>
    </div>
  );
}
