import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { explain } from "../shared/problems.ts";
import type { SpeechModel } from "../shared/speech.ts";
import { useTexts } from "./language.ts";
import { settingsLink, voiceLink } from "./place.ts";
import type { Recording } from "./recording.ts";
import type { Voice, VoiceNote } from "./useVoice.ts";

const MICROPHONE = "M9 2a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0v-4A2.5 2.5 0 0 0 9 2zM4 8.5a5 5 0 0 0 10 0M9 13.5V16";
const TICK_MS = 70;
/** How many bars of the volume fit on the widest screen */
const BARS = 240;

const inGigabytes = (bytes: number) => (bytes / 1e9).toFixed(1);
export const sizeOf = ({ size }: SpeechModel) => `${inGigabytes(size)} GB`;

export function VoiceButton({ voice, disabled }: { voice: Voice; disabled: boolean }) {
  const texts = useTexts().voice;
  const { view, phase, press } = voice;
  if (!view || view.place === "off") return null;
  return (
    <button
      type="button"
      className="icon microphone"
      aria-label={texts.speak}
      title={texts.speak}
      aria-pressed={phase === "recording"}
      disabled={disabled || phase === "starting" || phase === "working"}
      onClick={() => void press()}
    >
      <svg viewBox="0 0 18 18" width="18" height="18" fill="none" aria-hidden="true">
        <path d={MICROPHONE} />
      </svg>
    </button>
  );
}

/** What goes on, above the text: the question whether to use it, the download, or the recording */
export function VoiceBar({ voice }: { voice: Voice }) {
  const texts = useTexts().voice;
  const { view, phase, recording } = voice;
  if (!view) return null;
  if (phase === "recording" && recording) {
    return <RecordingBar recording={recording} longest={voice.longest} onDiscard={voice.discard} onFinish={() => void voice.finish()} />;
  }
  if (phase === "working") {
    return (
      <div className="voice-bar" role="status">
        <span className="dim">{texts.working}</span>
      </div>
    );
  }
  if (view.model.state === "loading") {
    return (
      <div className="voice-bar">
        <FetchProgress model={view.model} onStop={() => void voice.stopFetching()} />
      </div>
    );
  }
  if (phase !== "asking") return null;
  const isOn = view.place === "here";
  return (
    <section className="voice-bar voice-question" aria-label={isOn ? texts.askForModel : texts.ask}>
      <b>{isOn ? texts.askForModel : texts.ask}</b>
      <span className="small dim">{texts.askHint(sizeOf(view.model), view.source.replace(/^https?:\/\//, ""))}</span>
      <div className="choices">
        <button type="button" className="main" onClick={() => void voice.enable()}>
          {isOn ? texts.fetch : texts.enable}
        </button>
        <button type="button" onClick={voice.later}>
          {texts.later}
        </button>
        <button type="button" className="plain" onClick={() => void voice.hide()}>
          {texts.never}
        </button>
        <a className="small" href={voiceLink}>
          {texts.otherPlaces}
        </a>
      </div>
    </section>
  );
}

type ProgressProps = { model: SpeechModel; onStop: () => void };

export function FetchProgress({ model: { loaded, size }, onStop }: ProgressProps) {
  const texts = useTexts().voice;
  return (
    <>
      <span>{texts.fetching}</span>
      <progress aria-label={texts.fetching} max={size} value={loaded} />
      <span className="dim">{texts.fetched(inGigabytes(loaded), inGigabytes(size))}</span>
      <button type="button" className="plain" onClick={onStop}>
        {texts.stopFetching}
      </button>
    </>
  );
}

type RecordingProps = {
  recording: Recording;
  /** Milliseconds until it ends by itself */
  longest: number;
  onDiscard: () => void;
  onFinish: () => void;
};

function RecordingBar({ recording, longest, onDiscard, onFinish }: RecordingProps) {
  const texts = useTexts().voice;
  const [{ since, now, levels }, setState] = useState(() => ({ since: Date.now(), now: Date.now(), levels: [] as number[] }));
  const finish = useEffectEvent(onFinish);

  useEffect(() => {
    const timer = setInterval(
      () => setState(({ since, levels }) => ({ since, now: Date.now(), levels: [...levels, recording.level()].slice(-BARS) })),
      TICK_MS,
    );
    const end = setTimeout(() => finish(), longest);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [recording]);

  const seconds = Math.floor((now - since) / 1000);
  return (
    <div className="voice-bar" role="group" aria-label={texts.recording}>
      <span className="mark" aria-hidden="true" />
      <time>{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</time>
      <span className="wave" aria-hidden="true">
        {levels.map((level, index) => (
          // A voice is mostly in the lower half of what is possible.
          <i key={index} style={{ height: `${Math.round(10 + 90 * Math.min(1, level * 2))}%` }} />
        ))}
      </span>
      <button type="button" className="plain" title="Esc" onClick={onDiscard}>
        {texts.discard}
      </button>
      <button type="button" className="main" title="Enter" onClick={onFinish}>
        {texts.finish}
      </button>
    </div>
  );
}

/** What came out, below the text. The user should see which words don't come from the model alone. */
export function VoiceNotes({ voice }: { voice: Voice }) {
  const allTexts = useTexts();
  const texts = allTexts.voice;
  const { phase, spoken, canTakeBack, offer, note } = voice;
  if (phase !== "idle") return null;
  const { fixed = [], terms = [] } = spoken ?? {};
  if (fixed.length === 0 && terms.length === 0 && !offer && !note) return null;

  function describe(note: VoiceNote): ReactNode {
    switch (note.kind) {
      case "learned":
        return (
          <>
            {texts.learned(note.write)} <a href={voiceLink}>{texts.showGlossary}</a>
          </>
        );
      case "hidden":
        return (
          <>
            {texts.hidden} <a href={settingsLink}>{texts.showSettings}</a>
          </>
        );
      case "no-microphone":
        return texts.noMicrophone(note.reason);
      case "problem":
        return explain(allTexts, note.problem);
      default:
        return texts[note.kind];
    }
  }

  const isAlert = note && ["problem", "refused", "no-microphone"].includes(note.kind);
  return (
    <div className="voice-notes">
      {note && (
        <p className={isAlert ? "alert" : undefined} role={isAlert ? "alert" : "status"}>
          {describe(note)}
        </p>
      )}
      {fixed.length > 0 && (
        <p>
          <span>
            {texts.fixed} <b>{fixed.map(({ from, to }) => `${from} → ${to}`).join(", ")}</b>
          </span>
          {canTakeBack && (
            <button type="button" className="link" onClick={voice.takeBack}>
              {texts.takeBack}
            </button>
          )}
        </p>
      )}
      {terms.length > 0 && (
        <p>
          <span>
            {texts.written} <b>{terms.join(", ")}</b>
          </span>
        </p>
      )}
      {offer && (
        <p className="offer">
          <span>{texts.offer(offer.heard, offer.write)}</span>
          <button type="button" onClick={() => voice.answerOffer(true)}>
            {texts.learn}
          </button>
          <button type="button" className="plain" onClick={() => voice.answerOffer(false)}>
            {texts.dontLearn}
          </button>
        </p>
      )}
    </div>
  );
}

/** Says what hears the voice and where it goes while the user speaks. */
export function VoicePlace({ voice }: { voice: Voice }) {
  const { going, microphone: label } = useTexts().voice;
  const { view, phase, recording } = voice;
  if (!view || !recording) return null;
  const { microphone, microphones } = recording;
  return (
    <>
      {phase === "recording" && (
        <select aria-label={label} value={microphone} onChange={({ target }) => void voice.chooseMicrophone(target.value)}>
          {microphones.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      )}
      <span>{view.place === "azure" ? going.azure : going.here}</span>
    </>
  );
}
