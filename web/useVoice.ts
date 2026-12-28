import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Problem } from "../shared/problems.ts";
import type { SpeechPlace, SpeechView, Spoken } from "../shared/speech.ts";
import {
  addTerm,
  beginSpeech,
  changeSetting,
  deleteSpeechModel,
  fetchSpeech,
  fetchSpeechModel,
  toProblem,
  transcribe,
} from "./api.ts";
import { findCorrections, type Correction } from "./correction.ts";
import { useLanguage } from "./language.ts";
import { record, type Recording } from "./recording.ts";
import { SettingsChangeContext } from "./settingsChange.ts";

/** After this, a recording becomes text by itself. */
const LONGEST_MS = 5 * 60_000;
/** A correction counts once the user has stopped typing for this long. */
const PAUSE_MS = 600;
const CHECK_INTERVAL_MS = 500;

type Phase = "idle" | "asking" | "starting" | "recording" | "working";

/** What the screen says about the last thing that happened */
export type VoiceNote =
  | { kind: "ready" | "hidden" | "silent" | "refused" }
  | { kind: "no-microphone"; reason: string }
  | { kind: "problem"; problem: Problem }
  | { kind: "learned"; write: string };

type Options = {
  area: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onText: (change: (text: string) => string) => void;
  /** Whom the message is for */
  expert?: string;
  project?: string;
};

export const isReady = ({ place, model }: SpeechView) =>
  place === "azure" || (place === "here" && model.state === "ready");

/**
 * Whether the user still has to hear how fetching the model ends. It lasts as long as the page, because
 * the message field is a new one whenever the user goes somewhere else.
 */
let isAwaited = false;

/** Lets the user speak instead of typing. What they say gets into the text, and they send it themselves. */
export function useVoice({ area, text, onText, expert, project }: Options) {
  const language = useLanguage();
  const [view, setView] = useState<SpeechView | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [recording, setRecording] = useState<Recording | null>(null);
  const [spoken, setSpoken] = useState<Spoken | null>(null);
  /** The text that corrections are compared with */
  const [base, setBase] = useState("");
  const [offer, setOffer] = useState<Correction | null>(null);
  /** The words that it was already asked about */
  const [answered, setAnswered] = useState<string[]>([]);
  const [note, setNote] = useState<VoiceNote | null>(null);
  const isGone = useRef(false);
  const onSettingsChange = useContext(SettingsChangeContext);

  const isLoading = view?.model.state === "loading";
  const fail = (error: unknown) => setNote({ kind: "problem", problem: toProblem(error) });

  // If the app doesn't answer, the rest of the screen says so.
  useEffect(() => void fetchSpeech().then(follow, () => {}), []);

  useEffect(() => {
    isGone.current = false;
    return () => void (isGone.current = true);
  }, []);
  useEffect(() => () => recording?.discard(), [recording]);

  useEffect(() => {
    if (!isLoading) return;
    const timer = setInterval(() => fetchSpeech().then(follow, fail), CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isLoading]);

  // What was sent or deleted needs no notes any more.
  useEffect(() => {
    if (text !== "") return;
    setSpoken(null);
    setOffer(null);
  }, [text]);

  useEffect(() => {
    if (!spoken) return;
    const timer = setTimeout(() => {
      const corrections = findCorrections(base, text, spoken.text);
      setOffer(corrections.find(({ heard }) => !answered.includes(heard)) ?? null);
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, base, spoken, answered]);

  /** Shows what is there, and says how fetching the model has ended. */
  function follow(next: SpeechView) {
    if (isGone.current) return;
    setView(next);
    const wasAwaited = isAwaited;
    isAwaited = next.model.state === "loading";
    if (isAwaited || !wasAwaited) return;
    if (next.model.problem) setNote({ kind: "problem", problem: next.model.problem });
    else if (isReady(next)) setNote({ kind: "ready" });
  }

  async function run(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      fail(error);
    }
  }

  const choose = async (place: SpeechPlace) =>
    onSettingsChange(await changeSetting(["voice", "transcribe"], place));

  function press() {
    if (phase === "recording") return finish();
    return run(async () => {
      // The settings may have changed since.
      const now = await fetchSpeech();
      follow(now);
      setNote(null);
      if (isReady(now)) await start(now.microphone);
      else setPhase(now.model.state === "loading" ? "idle" : "asking");
    });
  }

  async function start(microphone: string | null) {
    setPhase("starting");
    let started: Recording;
    try {
      started = await record(microphone);
    } catch (error) {
      const { name, message } = error as Error;
      setPhase("idle");
      setNote(name === "NotAllowedError" ? { kind: "refused" } : { kind: "no-microphone", reason: message });
      return;
    }
    // The user may have left while the browser was asking.
    if (isGone.current) return started.discard();
    setSpoken(null);
    setOffer(null);
    setRecording(started);
    setPhase("recording");
    area.current?.focus();
    await beginSpeech();
  }

  async function finish() {
    if (!recording) return;
    setPhase("working");
    await run(async () => {
      const result = await transcribe(await recording.finish(), { language, expert, project });
      if (result) insert(result);
      else setNote({ kind: "silent" });
    });
    setRecording(null);
    setPhase("idle");
    area.current?.focus();
  }

  /** Begins again with another microphone, which is used from now on. */
  function chooseMicrophone(name: string) {
    discard();
    return run(async () => {
      onSettingsChange(await changeSetting(["voice", "microphone"], name));
      await start(name);
    });
  }

  /** Puts the text where the cursor is, or at the end if the user looks at something else by now. */
  function insert(result: Spoken) {
    const { selectionStart: start, selectionEnd: end } = area.current ?? {};
    let next = "";
    flushSync(() => {
      onText((text) => (next = text.slice(0, start) + result.text + text.slice(end ?? text.length)));
      setSpoken(result);
      setBase(next);
      setAnswered([]);
    });
    const cursor = (start ?? 0) + result.text.length;
    area.current?.setSelectionRange(cursor, cursor);
  }

  function discard() {
    recording?.discard();
    setRecording(null);
    setPhase("idle");
    area.current?.focus();
  }

  /** Brings back the text without what the glossary has put right. */
  function takeBack() {
    if (!spoken) return;
    const { text: written, heard } = spoken;
    onText((text) => text.replace(written, () => heard));
    setBase(base.replace(written, () => heard));
    setSpoken({ ...spoken, text: heard, fixed: [] });
    area.current?.focus();
  }

  function answerOffer(learns: boolean) {
    if (!offer) return;
    const { heard, write } = offer;
    if (learns) {
      void run(async () => {
        await addTerm({ write, heard: [heard], origin: "learned" });
        setNote({ kind: "learned", write });
      });
    }
    setOffer(null);
    setAnswered([...answered, heard]);
    area.current?.focus();
  }

  return {
    view,
    phase,
    recording,
    spoken,
    /** Whether what came can still be taken back as a whole */
    canTakeBack: spoken !== null && text.includes(spoken.text),
    offer,
    note,
    longest: LONGEST_MS,
    press,
    finish,
    discard,
    chooseMicrophone,
    takeBack,
    answerOffer,
    /** Switches voice input on and fetches the model. */
    enable: () =>
      run(async () => {
        if (view?.place !== "here") await choose("here");
        setPhase("idle");
        isAwaited = true;
        follow(await fetchSpeechModel());
      }),
    hide: () =>
      run(async () => {
        await choose("off");
        setPhase("idle");
        setView(await fetchSpeech());
        setNote({ kind: "hidden" });
      }),
    later: () => {
      setPhase("idle");
      area.current?.focus();
    },
    stopFetching: () => run(async () => follow(await deleteSpeechModel())),
    /** The user goes on typing. */
    dropNote: () => setNote(null),
  };
}

export type Voice = ReturnType<typeof useVoice>;
