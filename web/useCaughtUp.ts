import { useContext, useEffect, useState } from "react";
import type { Message } from "../shared/chat.ts";
import { fetchSettings } from "./api.ts";
import { SettingsChangeContext } from "./settingsChange.ts";

/**
 * Loads anew what tsukibito changes in a conversation. Returns whether the screen already shows how
 * things are after the message with a change. Until then, the change would look undone.
 */
export function useCaughtUp(
  messages: Message[],
  reload: () => Promise<void>,
  onError: (error: unknown) => void,
): (id: string) => boolean {
  const onSettings = useContext(SettingsChangeContext);
  const [known, setKnown] = useState<string[]>([]);
  const changing = messages.filter(({ edits, appEdits }) => edits || appEdits);
  const ids = changing.map(({ id }) => id);
  const changesSettings = changing.some(({ appEdits = [] }) =>
    appEdits.some(({ thing }) => thing === "setting" || thing === "expert"),
  );
  useEffect(() => {
    if (ids.length === 0) return;
    const loading = [reload(), ...(changesSettings ? [fetchSettings().then(onSettings)] : [])];
    Promise.all(loading).then(() => setKnown((earlier) => [...earlier, ...ids]), onError);
  }, [ids.join()]);
  return (id) => known.includes(id);
}
