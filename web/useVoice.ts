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
import { canListen } from "./frames.ts";
import { useLanguage } from "./language.ts";
import { exchange, find, place, type Placed } from "./placed.ts";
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
  | { kind: "ready" | "hidden" | "silent" | "refused" | "unsupported" }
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

/** What the last recording has given so far */
type Said = {
  pieces: Placed[];
  /** The text that corrections are compared with */
  base: string;
  /** What the user has corrected before the last piece came */
  corrected: Correction[];
};
const NOTHING: Said = { pieces: [], base: "", corrected: [] };

/** A recording whose pieces are on their way. They become text in the order in which they were said. */
type Turn = {
  /** Whether those until now have given any */
  hasText: Promise<boolean>;
  /** Whether nothing more of it is wanted */
  isOver: boolean;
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
  const turn = useRef<Turn>(null);
  const [said, setSaid] = useState(NOTHING);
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
    setSaid(NOTHING);
    setOffer(null);
  }, [text]);

  useEffect(() => {
    if (said.pieces.length === 0) return;
    const timer = setTimeout(() => {
      const corrections = [...said.corrected, ...findCorrections(said.base, text, said.pieces)];
      setOffer(corrections.find(({ heard }) => !answered.includes(heard)) ?? null);
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text, said, answered]);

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
    if (!canListen()) return setNote({ kind: "unsupported" });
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
    const next: Turn = { hasText: Promise.resolve(false), isOver: false };
    let started: Recording;
    try {
      started = await record(microphone, (piece) => void write(next, piece).catch((error) => giveUp(next, error)));
    } catch (error) {
      const { name, message } = error as Error;
      setPhase("idle");
      setNote(name === "NotAllowedError" ? { kind: "refused" } : { kind: "no-microphone", reason: message });
      return;
    }
    // The user may have left while the browser was asking.
    if (isGone.current) return started.discard();
    turn.current = next;
    setSaid(NOTHING);
    setOffer(null);
    setAnswered([]);
    setRecording(started);
    setPhase("recording");
    area.current?.focus();
    await beginSpeech();
  }

  async function finish() {
    if (!recording || !turn.current) return;
    setPhase("working");
    try {
      const last = await recording.finish();
      if (!(await write(turn.current, Promise.resolve(last)))) setNote({ kind: "silent" });
      end();
    } catch (error) {
      giveUp(turn.current, error);
    }
  }

  /** Makes text of a piece, and tells whether the recording has given any so far. */
  function write(turn: Turn, piece: Promise<Blob>): Promise<boolean> {
    const result = piece.then((sound) => transcribe(sound, { language, expert, project }));
    turn.hasText = Promise.all([turn.hasText, result]).then(([hasText, spoken]) => {
      if (!spoken || turn.isOver) return hasText;
      insert(spoken);
      return true;
    });
    return turn.hasText;
  }

  /** What has become text stays. */
  function giveUp(turn: Turn, error: unknown) {
    if (turn.isOver) return;
    turn.isOver = true;
    fail(error);
    end();
  }

  function end() {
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
  function insert(spoken: Spoken) {
    const { selectionStart: start, selectionEnd: end } = area.current ?? {};
    let cursor = 0;
    flushSync(() => {
      onText((before) => {
        const { text, piece } = place(before, spoken, start ?? before.length, end ?? before.length);
        cursor = piece.at + piece.text.length;
        setSaid(({ pieces, base, corrected }) => ({
          pieces: [...pieces, piece],
          base: text,
          corrected: [...corrected, ...findCorrections(base, before, pieces)],
        }));
        return text;
      });
    });
    area.current?.setSelectionRange(cursor, cursor);
  }

  /** Throws the recording away, with the text that it has given. */
  function discard() {
    if (turn.current) turn.current.isOver = true;
    onText((text) => exchange(text, said.pieces, ({ replaced }) => replaced));
    setSaid(NOTHING);
    end();
  }

  /** Brings back the text without what the glossary has put right. */
  function takeBack() {
    const isFixed = ({ fixed }: Placed) => fixed.length > 0;
    const withoutFixes = (text: string) => exchange(text, said.pieces.filter(isFixed), ({ heard }) => heard);
    onText(withoutFixes);
    setSaid({
      ...said,
      pieces: said.pieces.map((piece) => (isFixed(piece) ? { ...piece, text: piece.heard, fixed: [] } : piece)),
      base: withoutFixes(said.base),
    });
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
    /** What the glossary has put right, and which other words are written as in it */
    fixed: uniqueBy(said.pieces.flatMap(({ fixed }) => fixed), ({ from }) => from),
    terms: uniqueBy(said.pieces.flatMap(({ terms }) => terms), (term) => term),
    /** Whether something that was put right can still be taken back */
    canTakeBack: said.pieces.some((piece) => piece.fixed.length > 0 && find(text, piece) !== -1),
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

const uniqueBy = <Item>(items: Item[], key: (item: Item) => string) => [
  ...new Map(items.map((item) => [key(item), item])).values(),
];

export type Voice = ReturnType<typeof useVoice>;
