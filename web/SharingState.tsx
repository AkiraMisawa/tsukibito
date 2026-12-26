import { useEffect, useState } from "react";
import { explain } from "../shared/problems.ts";
import type { Sharing } from "../shared/sharing.ts";
import { fetchSharing, updateSharedExperts } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";

const REFRESH_INTERVAL_MS = 1000;

/** How up to date the shared experts are, with a button to update them now */
export function SharingState({ onError }: { onError: (error: unknown) => void }) {
  const allTexts = useTexts();
  const texts = allTexts.settings.sharing;
  const language = useLanguage();
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    const load = () => fetchSharing().then(setSharing, onError);
    void load();
    const timer = setInterval(load, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  if (!sharing) return null;
  const { updatedAt, updating, waiting, experts, problem } = sharing;
  const busy = asked || updating;

  async function update() {
    setAsked(true);
    await updateSharedExperts().then(setSharing, onError);
    setAsked(false);
  }

  function describe(): string {
    if (busy) return texts.updating;
    if (waiting) return texts.waiting;
    if (!updatedAt) return texts.never;
    return texts.updatedAt(texts.experts(experts), formatMoment(updatedAt, language));
  }

  return (
    <>
      <p className="sharing">
        <span role="status">{describe()}</span>
        <button type="button" disabled={busy} onClick={() => void update()}>
          {texts.update}
        </button>
      </p>
      {problem && !busy && (
        <p className="alert" role="alert">
          {explain(allTexts, problem)}
        </p>
      )}
    </>
  );
}
