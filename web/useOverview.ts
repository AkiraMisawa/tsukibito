import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatSummary, Expert } from "../shared/chat.ts";
import { fetchChats, fetchExperts } from "./api.ts";

const REFRESH_INTERVAL_MS = 2000;

export type Overview = { chats: ChatSummary[]; experts: Expert[] };

/** 会話と専門家の一覧。開いていない会話の進み具合も分かるように、見えている間は読み直し続ける。 */
export function useOverview(onError: (error: unknown) => void) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const loaded = useRef("");

  const reload = useCallback(async () => {
    const [chats, experts] = await Promise.all([fetchChats(), fetchExperts()]);
    const found = { chats, experts };
    // 変わっていなければ、画面を描き直さない。
    const text = JSON.stringify(found);
    if (text === loaded.current) return;
    loaded.current = text;
    setOverview(found);
  }, []);

  useEffect(() => {
    reload().catch(onError);
    const timer = setInterval(() => {
      // 一時的に読めなくても、次で読み直すので知らせない。
      if (!document.hidden) reload().catch(() => {});
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  return { overview, reload };
}
