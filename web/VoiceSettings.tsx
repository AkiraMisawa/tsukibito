import { useEffect, useState, type ReactNode } from "react";
import type { ConfigFile } from "../shared/config.ts";
import { explain } from "../shared/problems.ts";
import type { SpeechView } from "../shared/speech.ts";
import { deleteSpeechModel, fetchSpeech, fetchSpeechModel } from "./api.ts";
import { Glossary } from "./Glossary.tsx";
import { useTexts } from "./language.ts";
import { VOICE } from "./place.ts";
import { useAim } from "./useAim.ts";
import { FetchProgress, sizeOf } from "./Voice.tsx";

const CHECK_INTERVAL_MS = 500;

type Props = {
  /** The settings about it */
  children: ReactNode;
  values: ConfigFile["voice"];
  /** Whether the user has come for this part */
  isAim: boolean;
  onError: (error: unknown) => void;
};

/** Where speech becomes text, the model for that, and the terms that it should know */
export function VoiceSettings({ children, values, isAim, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.voice;
  const [view, setView] = useState<SpeechView | null>(null);
  const section = useAim(isAim, view !== null);
  const show = (asked: Promise<SpeechView>) => void asked.then(setView, onError);
  const isLoading = view?.model.state === "loading";

  useEffect(() => show(fetchSpeech()), [values]);
  useEffect(() => {
    if (!isLoading) return;
    const timer = setInterval(() => show(fetchSpeech()), CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isLoading]);

  if (!view) return null;
  const { model, place } = view;
  return (
    <section ref={section} data-group={VOICE} className="voice-settings" aria-label={allTexts.settings.groups.voice}>
      <h2>{allTexts.settings.groups.voice}</h2>
      {children}
      {(place === "here" || model.state !== "none") && (
        <div className="speech-model">
          {model.state === "loading" && <FetchProgress model={model} onStop={() => show(deleteSpeechModel())} />}
          {model.state === "ready" && (
            <>
              <span>{texts.modelIsThere(sizeOf(model))}</span>
              <button type="button" className="plain" onClick={() => show(deleteSpeechModel())}>
                {texts.deleteModel}
              </button>
            </>
          )}
          {model.state === "none" && (
            <button type="button" className="main" onClick={() => show(fetchSpeechModel())}>
              {texts.fetchModel(sizeOf(model))}
            </button>
          )}
        </div>
      )}
      {model.problem && (
        <p className="alert" role="alert">
          {explain(allTexts, model.problem)}
        </p>
      )}
      <p className="small dim">{texts.promise}</p>
      <Glossary onError={onError} />
    </section>
  );
}
