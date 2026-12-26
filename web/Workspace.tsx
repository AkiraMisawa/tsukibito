import { useEffect, useReducer, useState } from "react";
import {
  applyChatEvent,
  emptyChat,
  type Activity,
  type Message,
  type Models,
} from "../shared/chat.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { SettingsView } from "../shared/settings.ts";
import {
  answerApproval,
  createChat,
  deleteChat,
  fetchModels,
  finishRequest,
  sendMessage,
  setExpertModel,
  stopChat,
  toProblem,
  watchChat,
} from "./api.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { expertName, StateBadge } from "./ChatList.tsx";
import { Composer } from "./Composer.tsx";
import { EffortPicker } from "./EffortPicker.tsx";
import { ExpertPage } from "./ExpertPage.tsx";
import { HomePage } from "./HomePage.tsx";
import { useTexts } from "./language.ts";
import { Messages } from "./Messages.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { chatLink, expertLink, settingsLink, usePlace } from "./place.ts";
import { SettingsPage } from "./SettingsPage.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { TriggerList, TriggersPage } from "./Triggers.tsx";
import { UsageLine } from "./UsageLine.tsx";
import { UsagePage } from "./UsagePage.tsx";
import { useNotifications } from "./useNotifications.ts";
import { emptyOverview, useOverview } from "./useOverview.ts";

type Props = {
  /** null if they can't be read */
  settings: SettingsView | null;
  onSettingsChange: (settings: SettingsView) => void;
};

export function Workspace({ settings, onSettingsChange }: Props) {
  const texts = useTexts();
  const place = usePlace();
  const inSettings = place.kind === "settings";
  const canTalk = !["settings", "usage", "triggers"].includes(place.kind);
  const chatId = place.kind === "chat" ? place.id : null;
  const [models, setModels] = useState<Models | null>(null);
  const [chat, dispatch] = useReducer(applyChatEvent, emptyChat);
  /** A model chosen in this view. Used from the next message on */
  const [picked, setPicked] = useState<string | null>(null);
  /** The same for the effort. null stands for the default of the model */
  const [pickedEffort, setPickedEffort] = useState<Effort | null>();
  /** Whether the sidebar is open on a narrow screen. On a wide one it always shows */
  const [listOpen, setListOpen] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  const report = (error: unknown) => setProblem(toProblem(error));
  const { overview, reload } = useOverview(report);
  const { chats, experts, triggers } = overview ?? emptyOverview;
  useNotifications(overview?.chats);

  // The settings can change which models there are.
  useEffect(() => {
    if (!inSettings) fetchModels().then(setModels, report);
  }, [inSettings]);

  useEffect(() => {
    dispatch({ type: "snapshot", state: emptyChat });
    setPicked(null);
    setPickedEffort(undefined);
    setProblem(null);
    if (!chatId) return;
    return watchChat(chatId, dispatch, () => setProblem({ code: "chat-not-found" }));
  }, [chatId]);

  useEffect(() => void reload().catch(() => {}), [chatId, chat.running]);

  const { title, request } = chats.find(({ id }) => id === chatId) ?? {};
  const expertId = place.kind === "expert" ? place.id : request?.expert;
  const expert = experts.find(({ id }) => id === expertId);

  const options = models?.options ?? [];
  const wanted = picked ?? chat.model ?? expert?.model;
  const { id: model, efforts = [] } = options.find(({ id }) => id === wanted) ?? options[0] ?? {};
  const usualEffort = expert?.effort ?? settings?.settings.defaultEffort;
  const currentEffort = chat.model ? chat.effort : usualEffort;
  const effort = closestEffort(pickedEffort === undefined ? currentEffort : pickedEffort, efforts);

  /** Returns whether the message was sent. Creates the conversation if there is none yet. */
  async function send(text: string, files: File[]): Promise<boolean> {
    if (!model) return false;
    setProblem(null);
    try {
      const id = chatId ?? (await createChat(model, expert?.id));
      await sendMessage(id, text, model, effort, files);
      if (chatId) {
        setPicked(null);
        setPickedEffort(undefined);
      } else location.hash = chatLink(id);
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

  /** Shows a request made to an expert in this conversation, with its progress. */
  function renderRequest({ id, text, requestId }: Message) {
    const asked = chats.find(
      (chat) => chat.id === requestId || chat.request?.askedBy?.callId === id,
    );
    if (!asked?.request) return <span className="request">{texts.chats.request(text)}</span>;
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
      {request.problem && <span className="notice">{explain(texts, request.problem)}</span>}
      {request.state !== "done" && !chat.running && (
        <button
          type="button"
          className="quiet"
          onClick={() => void finishRequest(chatId).then(reload).catch(report)}
        >
          {texts.chats.finish}
        </button>
      )}
    </div>
  );

  /** Questions of this conversation, and of the experts that were asked in it */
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

  const automaticWork = {
    overview: { chats, experts, triggers },
    models: options,
    onChange: reload,
    onError: report,
  };
  const error = problem ? explain(texts, problem) : chat.error;
  const working = chat.running && chat.approvals.length === 0;
  const activity = working ? describeActivity(texts, chat.activity) : null;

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
          {texts.sidebar.toggle}
        </button>
      </header>

      <Sidebar
        overview={{ chats, experts, triggers }}
        place={place}
        onDelete={remove}
        onError={report}
        onNavigate={() => setListOpen(false)}
      />

      {inSettings ? (
        settings && <SettingsPage view={settings} onChange={onSettingsChange} />
      ) : place.kind === "usage" ? (
        <UsagePage
          chats={chats}
          experts={experts}
          configPath={settings?.configPath ?? "config.json"}
          onError={report}
        />
      ) : place.kind === "expert" && expert ? (
        <ExpertPage
          key={expert.id}
          expert={expert}
          chats={chats}
          models={options}
          onModelChange={(model, effort) =>
            void setExpertModel(expert.id, model, effort).then(reload).catch(report)
          }
          onDelete={remove}
        >
          <TriggerList {...automaticWork} expert={expert} />
        </ExpertPage>
      ) : place.kind === "triggers" ? (
        <TriggersPage {...automaticWork} />
      ) : chatId ? (
        <Messages
          key={chatId}
          messages={chat.messages}
          running={chat.running}
          activity={activity}
          heading={heading}
          renderRequest={renderRequest}
        />
      ) : (
        <HomePage overview={{ chats, experts, triggers }} onDelete={remove} />
      )}

      {!canTalk && error && (
        <footer>
          <p className="notice" role="alert">
            {error}
          </p>
        </footer>
      )}
      {canTalk && (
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
              {texts.home.noModels} <a href={settingsLink}>{texts.home.openSettings}</a>
            </p>
          )}
          {models?.problems.map((problem) => (
            <p key={problem.code} className="notice">
              {explain(texts, problem)}
            </p>
          ))}
          {Object.entries(chat.brokenServers).map(([name, reason]) => (
            <p key={name} className="notice">
              {texts.home.serverProblem(name, explain(texts, reason))}
            </p>
          ))}
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
          <Composer
            key={location.hash}
            initialText={place.kind === "new-expert" ? texts.expert.newExpertDraft : ""}
            running={chat.running}
            disabled={!model || (expertId !== undefined && !!expert?.problem)}
            onSend={send}
            onStop={() => chatId && stopChat(chatId).catch(report)}
          >
            <ModelPicker options={options} value={model} onChange={setPicked} />
            <EffortPicker offered={efforts} value={effort} onChange={setPickedEffort} />
          </Composer>
          {chat.usage.input > 0 && <UsageLine usage={chat.usage} />}
        </footer>
      )}
    </div>
  );
}

function describeActivity(texts: Texts, activity: Activity | null): string {
  if (!activity) return texts.working;
  const { tool, server } = activity;
  if (server) return texts.running(`${server} / ${tool}`);
  return texts.activities[tool] ?? texts.running(tool);
}
