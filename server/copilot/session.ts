import type { CopilotSession, SessionEvent } from "@github/copilot-sdk";
import { addUsage, applyChatEvent } from "../../shared/chat.ts";
import type { Session } from "../engine.ts";
import type { GraphData } from "../graphStore.ts";
import { eventTranslator, restoreChat, serverEvent, totalUsage } from "./events.ts";

type Options = {
  /** Returns the data that draw_graph saved */
  readGraph: (id: string) => GraphData | null;
  /** Throws the reason if the model can't be used */
  checkModel: (model: string | null) => Promise<void>;
};

export async function openSession(
  session: CopilotSession,
  { readGraph, checkModel }: Options,
): Promise<Session> {
  const translate = eventTranslator(readGraph);
  const [events, { servers }, metrics] = await Promise.all([
    session.getEvents(),
    session.rpc.mcp.list(),
    session.rpc.usage.getMetrics(),
  ]);
  // The events about servers that failed to connect came before we listened, so ask again.
  const state = servers
    .map(({ name, status, error }) => serverEvent(name, status, error))
    .reduce(applyChatEvent, restoreChat(events, translate));
  // The saved events have only the usage of summaries, which the totals lack.
  const usage = addUsage(totalUsage(metrics), state.usage);
  let { model } = state;
  let stopped = false;

  /**
   * The SDK confirms a stop before it reports the end of the reply. If the conversation is closed and
   * opened again in between, that end arrives here and would count for the reply that goes on now.
   */
  const isEndOfEarlierReply = (event: SessionEvent) => {
    // An MCP server can stop a reply too.
    if (event.type === "abort" && event.data.reason !== "user_initiated") stopped = true;
    return event.type === "session.idle" && event.data.aborted && !stopped;
  };

  return {
    id: session.sessionId,
    state: { ...state, usage },
    on: (listener) =>
      void session.on((event) => {
        if (!isEndOfEarlierReply(event)) translate(event).forEach(listener);
      }),
    switchTo: async (modelId, reasoningEffort) => {
      await checkModel(modelId);
      // Without an effort the SDK would keep the last one, also for models that refuse it.
      await session.rpc.model.switchTo({ modelId, reasoningEffort });
      model = modelId;
    },
    send: async (prompt, attachments) => {
      // The user may have signed out since the last message.
      await checkModel(model);
      const blobs = attachments.map(({ name, ...blob }) => {
        return { type: "blob" as const, displayName: name, ...blob };
      });
      await session.send({ prompt, attachments: blobs });
    },
    stop: () => {
      stopped = true;
      return session.abort();
    },
    close: async () => {
      await session.disconnect();
      if (process.env.VARIANT === "2") await new Promise((r) => setTimeout(r, 500));
    },
  };
}
