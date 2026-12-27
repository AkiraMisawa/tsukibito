import { useEffect, useRef, useState, type ReactNode } from "react";
import { explain } from "../shared/problems.ts";
import type { SyncState } from "../shared/sharing.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";

const REFRESH_INTERVAL_MS = 1000;

type Props<State> = {
  /** Returns null if the settings name no repository. */
  load: () => Promise<State | null>;
  update: () => Promise<State | null>;
  /** Says what there is as of a time */
  describe: (state: State, time: string) => string;
  /** What else there is to know */
  more?: (state: State) => ReactNode;
  onUpdated?: () => void;
  onError: (error: unknown) => void;
};

/** How up to date the files of a repository are, with a button to update them now */
export function RepositoryState<State extends SyncState>(props: Props<State>) {
  const { load, update, describe, more, onUpdated, onError } = props;
  const allTexts = useTexts();
  const texts = allTexts.settings.repository;
  const language = useLanguage();
  const [state, setState] = useState<State | null>(null);
  const [asked, setAsked] = useState(false);
  const updatedAt = state?.updatedAt;
  const known = useRef<string | null>(undefined);

  useEffect(() => {
    const refresh = () => load().then(setState, onError);
    void refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (known.current !== undefined && updatedAt !== known.current) onUpdated?.();
    known.current = updatedAt;
  }, [updatedAt]);

  if (!state) return null;
  const busy = asked || state.updating;

  async function updateNow() {
    setAsked(true);
    await update().then(setState, onError);
    setAsked(false);
  }

  function say(): string {
    if (busy) return texts.updating;
    if (state!.waiting) return texts.waiting;
    return updatedAt ? describe(state!, formatMoment(updatedAt, language)) : texts.never;
  }

  return (
    <>
      <p className="repository">
        <span role="status">{say()}</span>
        <button type="button" disabled={busy} onClick={() => void updateNow()}>
          {texts.update}
        </button>
      </p>
      {more?.(state)}
      {state.problem && !busy && (
        <p className="alert" role="alert">
          {explain(allTexts, state.problem)}
        </p>
      )}
    </>
  );
}
