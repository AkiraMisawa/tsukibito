import type { ChatSummary } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

/** How many conditions of a thread are verified. Nothing if it has none */
export function VerifiedCount({ chat: { request, inquiry } }: { chat: ChatSummary }) {
  const texts = useTexts().conditions;
  if (!request?.verified) return null;
  const { count, all } = request.verified;
  if (inquiry?.blocked) return <span className="verified-count is-short">{texts.notDone(count, all)}</span>;
  return <span className="verified-count">{texts.verified(count, all)}</span>;
}
