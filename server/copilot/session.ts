import type { CopilotSession } from "@github/copilot-sdk";
import { addUsage, applyChatEvent } from "../../shared/chat.ts";
import type { Session } from "../engine.ts";
import type { GraphData } from "../graphStore.ts";
import { eventTranslator, restoreChat, serverEvent, totalUsage } from "./events.ts";

/** `readGraph` returns the data that draw_graph saved. */
export async function openSession(
  session: CopilotSession,
  readGraph: (id: string) => GraphData | null,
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

  return {
    id: session.sessionId,
    state: { ...state, usage },
    on: (listener) => void session.on((event) => translate(event).forEach(listener)),
    // Without an effort the SDK would keep the last one, also for models that refuse it.
    switchTo: async (modelId, reasoningEffort) =>
      void (await session.rpc.model.switchTo({ modelId, reasoningEffort })),
    send: async (prompt, attachments) => {
      const blobs = attachments.map(({ name, ...blob }) => {
        return { type: "blob" as const, displayName: name, ...blob };
      });
      await session.send({ prompt, attachments: blobs });
    },
    stop: () => session.abort(),
    close: () => session.disconnect(),
  };
}
