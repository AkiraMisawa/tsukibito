import { useEffect, useReducer, useState, type ReactNode } from "react";
import {
  applyChatEvent,
  emptyChat,
  type Activity,
  type ChatSummary,
  type Message,
  type Models,
  type RequestResult,
} from "../shared/chat.ts";
import { closestEffort, type Effort } from "../shared/effort.ts";
import type { Texts } from "../shared/locales/index.ts";
import { canSwitch, providerOf } from "../shared/models.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { ConfigFile } from "../shared/config.ts";
import {
  answerApproval,
  createChat,
  deleteChat,
  finishRequest,
  sendMessage,
  stopChat,
  takeBackMessage,
  toProblem,
  watchChat,
} from "./api.ts";
import { ApprovalCard } from "./ApprovalCard.tsx";
import { Composer } from "./Composer.tsx";
import { EffortPicker } from "./EffortPicker.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { Line, Messages, speaks } from "./Messages.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import { usePeople } from "./people.ts";
import { chatLink, expertLink, homeLink, pageLink, settingsLink } from "./place.ts";
import { ReplyText } from "./ReplyText.tsx";
import { describeProgress, stateOf } from "./requests.ts";
import { StartPage } from "./StartPage.tsx";
import { ChatChip, StateChip } from "./State.tsx";
import { describeStart } from "./triggerTexts.ts";
import { UsageLine } from "./UsageLine.tsx";
import { emptyOverview, type Overview } from "./useOverview.ts";

type Props = {
  /** The open conversation, or null for a new one */
  chatId: string | null;
  /** Who the conversation is with. tsukibito if null */
  expertId: string | null;
  /** The start of a message for the user to finish */
  draft?: string;
  overview: Overview;
  models: Models | null;
  settings?: ConfigFile;
  /** What went wrong elsewhere on the page */
  problem: Problem | null;
  onProblem: (problem: Problem | null) => void;
  /** Called with the id of a new conversation before it opens */
  onStart: (chatId: string) => void;
  /** Loads the overview again. */
  onChange: () => Promise<void>;
};

/** A conversation, or the page to start one from */
export function Talk(props: Props) {
  const { chatId, expertId, draft, overview, models, settings, problem } = props;
  const { onProblem, onStart, onChange } = props;
  const { chats, experts, triggers } = overview;
  const texts = useTexts();
  const language = useLanguage();
  const people = usePeople();
  const [chat, dispatch] = useReducer(applyChatEvent, emptyChat);
  /** A model chosen in this view. Used from the next message on */
  const [picked, setPicked] = useState<string | null>(null);
  /** The same for the effort. null stands for the default of the model */
  const [pickedEffort, setPickedEffort] = useState<Effort | null>();
  /** How many messages were sent in this view */
  const [sent, setSent] = useState(0);

  const report = (error: unknown) => onProblem(toProblem(error));

  useEffect(() => {
    if (!chatId) return;
    return watchChat(chatId, dispatch, () => onProblem({ code: "chat-not-found" }));
  }, [chatId]);

  // Shows at once that an expert has been asked or has answered.
  useEffect(() => void onChange().catch(() => {}), [chatId, chat.running, chat.activity, chat.queue]);

  const summary = chats.find(({ id }) => id === chatId);
  const request = summary?.request;
  const person = people(expertId);
  const expert = experts.find(({ id }) => id === expertId);

  const options = (models?.options ?? []).filter(
    ({ id }) => !chat.model || canSwitch(chat.model, id),
  );
  const wanted = picked ?? chat.model ?? expert?.usual.model;
  const { id: model, efforts = [] } = options.find(({ id }) => id === wanted) ?? options[0] ?? {};
  const usualEffort = expert?.usual.effort ?? settings?.defaultEffort;
  const currentEffort = chat.model ? chat.effort : usualEffort;
  const effort = closestEffort(pickedEffort === undefined ? currentEffort : pickedEffort, efforts);

  /** Returns whether the message was sent. Creates the conversation if there is none yet. */
  async function send(text: string, files: File[]): Promise<boolean> {
    if (!model) return false;
    onProblem(null);
    try {
      const id = chatId ?? (await createChat(model, expert?.id));
      await sendMessage(id, text, model, effort, files);
      if (chatId) {
        setSent((count) => count + 1);
        setPicked(null);
        setPickedEffort(undefined);
      } else {
        onStart(id);
        location.hash = chatLink(id);
      }
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  }

  async function remove() {
    try {
      await deleteChat(chatId!);
      location.hash = expertId ? expertLink(expertId, "requests") : pageLink("requests");
      await onChange();
    } catch (error) {
      report(error);
    }
  }

  function renderResult({ id, title, state, text, problem }: RequestResult) {
    const asked = chats.find((chat) => chat.id === id);
    return (
      <Line person={people(asked?.request?.expert)}>
        <p>
          {asked ? <ChatChip chat={asked} /> : <span className="chat-chip">{title}</span>}{" "}
          {texts.chats.results[state]} {problem && explain(texts, problem)}
        </p>
        <div className="message assistant">
          <ReplyText text={text} writing={false} />
        </div>
      </Line>
    );
  }

  /** Shows a request made to an expert in this conversation with its progress. */
  function renderRequest({ id, text, requestId }: Message) {
    const asked = chats.find(
      (chat) => chat.id === requestId || chat.request?.askedBy?.callId === id,
    );
    if (!asked?.request) return <span className="chat-chip">{text}</span>;
    return (
      <p>
        <ChatChip chat={{ ...asked, title: text }} />{" "}
        {describeProgress(asked, people(asked.request.expert).name, texts)}
      </p>
    );
  }

  /** Questions of this conversation, and of the experts that were asked in it */
  const approvals = [
    ...chat.approvals.map((approval) => ({ approval, chatId, from: person })),
    ...chats
      .filter(({ request }) => chatId && request?.askedBy?.chatId === chatId)
      .flatMap(({ id, request }) =>
        request!.approvals.map((approval) => ({
          approval,
          chatId: id,
          from: people(request!.expert),
        })),
      ),
  ];

  function describeOpening() {
    if (request?.askedBy) return "manager";
    if (!request?.trigger) return null;
    const trigger = triggers.triggers.find(({ id }) => id === request.trigger);
    const start = trigger && describeStart(trigger, texts, language);
    return { event: [texts.chats.startedByItself, start].filter(Boolean).join(": ") };
  }

  const claudeIsOff = chat.model && providerOf(chat.model) === "claude" && !settings?.claude?.enabled;
  const working = chat.running && chat.approvals.length === 0;
  const error = problem ? explain(texts, problem) : chat.error;
  const requestError = request?.problem ? explain(texts, request.problem) : null;
  const missing = expert?.folders.filter(({ path }) => !path).map(({ name }) => name) ?? [];
  const notices: { text: string; link?: ReactNode; error?: boolean }[] = [
    ...(models && options.length === 0
      ? [
          {
            text: claudeIsOff ? explain(texts, { code: "claude-off" }) : texts.home.noModels,
            link: <a href={settingsLink}>{texts.home.openSettings}</a>,
          },
        ]
      : []),
    ...(models?.problems ?? []).map((problem) => ({ text: explain(texts, problem) })),
    ...Object.entries(chat.brokenServers).map(([name, reason]) => ({
      text: texts.home.serverProblem(name, explain(texts, reason)),
    })),
    ...(expert?.problem
      ? [{ text: texts.expert.problem(explain(texts, expert.problem)), error: true }]
      : []),
    ...(expert && missing.length > 0
      ? [
          {
            text: texts.expert.foldersMissing(missing.join(", ")),
            link: <a href={expertLink(expert.id, "settings")}>{texts.home.openSettings}</a>,
          },
        ]
      : []),
    // Automatic work that has failed has the same reason in both.
    ...[...new Set([requestError, error])].flatMap((text) => (text ? { text, error: true } : [])),
  ];

  return (
    <>
      {summary && (
        <TopicLine
          chat={summary}
          newLink={expertId ? expertLink(expertId) : homeLink}
          canFinish={request?.state === "waiting" && !chat.running}
          onFinish={() => void finishRequest(summary.id).then(onChange).catch(report)}
          onDelete={() => void remove()}
        />
      )}
      {chatId ? (
        <Messages
          messages={chat.messages}
          person={person}
          running={working}
          activity={working ? describeActivity(texts, chat.activity) : null}
          opening={describeOpening()}
          renderRequest={renderRequest}
          renderResult={renderResult}
          queue={chat.queue}
          queueNote={chat.running ? texts.chats.afterReply : texts.home.queued(person.name)}
          onTakeBack={({ id }) => void takeBackMessage(chatId, id).then(onChange).catch(report)}
          sent={sent}
          questions={approvals.length}
        >
          {approvals.map(({ approval, chatId, from }) => (
            <Line
              key={approval.id}
              person={from}
              goesOn={from.id === person.id && speaks(chat.messages.at(-1))}
            >
              <ApprovalCard
                approval={approval}
                onAnswer={(decision) =>
                  void answerApproval(chatId!, approval.id, decision).then(onChange).catch(report)
                }
              />
            </Line>
          ))}
        </Messages>
      ) : (
        <StartPage person={person} chats={chats} greeting={expert?.description}>
          {experts.length === 0 && overview !== emptyOverview && (
            <p>
              {texts.home.noExperts} <a href={pageLink("new-expert")}>{texts.sidebar.newExpert}</a>
            </p>
          )}
        </StartPage>
      )}
      <footer>
        {notices.map(({ text, link, error }) => (
          <p key={text} className={error ? "notice error" : "notice"} role={error ? "alert" : undefined}>
            {text} {link}
          </p>
        ))}
        <Composer
          placeholder={expertId ? texts.composer.askExpert(person.name) : texts.composer.askManager}
          initialText={draft}
          running={chat.running}
          disabled={!model || (expertId !== null && !!expert?.problem)}
          onSend={send}
          onStop={() => chatId && stopChat(chatId).catch(report)}
        >
          <ModelPicker options={options} value={model} onChange={setPicked} />
          <EffortPicker offered={efforts} value={effort} onChange={setPickedEffort} />
          {chat.usage.input > 0 && <UsageLine usage={chat.usage} />}
        </Composer>
      </footer>
    </>
  );
}

type TopicProps = {
  chat: ChatSummary;
  newLink: string;
  canFinish: boolean;
  onFinish: () => void;
  onDelete: () => void;
};

/** What the open conversation is about, and what can be done with it */
function TopicLine({ chat, newLink, canFinish, onFinish, onDelete }: TopicProps) {
  const { title, request } = chat;
  const { chats: texts, requests } = useTexts();
  const people = usePeople();
  const [deleting, setDeleting] = useState(false);
  const { origins } = requests;
  const state = stateOf(chat);
  const origin = request?.askedBy ? people().name : origins[request?.trigger ? "automatic" : "user"];

  return (
    <div className="topic">
      {state && <StateChip state={state} />}
      <p title={title}>{request ? `${title} · ${origin}` : title}</p>
      {deleting ? (
        <>
          <span>{texts.deleteWarning}</span>
          <button type="button" className="plain alert" onClick={onDelete}>
            {texts.confirmDelete}
          </button>
          <button type="button" className="plain" onClick={() => setDeleting(false)}>
            {texts.cancel}
          </button>
        </>
      ) : (
        <>
          <a className="plain" href={newLink}>
            {request ? texts.newRequest : texts.new}
          </a>
          {canFinish && (
            <button type="button" className="plain" onClick={onFinish}>
              {texts.finish}
            </button>
          )}
          <button type="button" className="plain" onClick={() => setDeleting(true)}>
            {texts.delete}
          </button>
        </>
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
