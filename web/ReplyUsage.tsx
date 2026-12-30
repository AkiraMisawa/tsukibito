import { useEffect, useState } from "react";
import type { Usage } from "../shared/chat.ts";
import type { ReplyKey } from "../shared/notes.ts";
import { fetchReplyUsage } from "./api.ts";
import { UsageLine } from "./UsageLine.tsx";

type Props = ReplyKey & { onError: (error: unknown) => void };

/**
 * What a complete reply has used. The style sheet shows it below the reply while the mouse is over
 * that. It stands there empty if nothing is known, or the one of the next reply would show instead.
 */
export function ReplyUsage({ chat, reply, onError }: Props) {
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    fetchReplyUsage(chat, reply).then(setUsage, onError);
  }, [chat, reply]);
  return <div className="spent">{usage && <UsageLine usage={usage} />}</div>;
}
