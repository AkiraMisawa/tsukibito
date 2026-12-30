import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { isEnter } from "./enter.ts";
import { useTexts } from "./language.ts";
import { useDraft } from "./useDraft.ts";
import { useRecall, type Earlier } from "./useRecall.ts";
import { useVoice } from "./useVoice.ts";
import { VoiceBar, VoiceButton, VoiceNotes, VoicePlace } from "./Voice.tsx";

type Props = {
  /** What the message is for. Each keeps its own until it is sent */
  place: string;
  /** Says who will get the message */
  placeholder: string;
  initialText?: string;
  /** Ids of the expert and the project that it is about */
  expert?: string;
  project?: string;
  running: boolean;
  disabled: boolean;
  /** What the user can bring back. Not set until it is known, or where it would be of no use */
  earlier?: Earlier;
  /** What the message could be an answer to */
  asked?: string;
  /** `asked` is what that was when the user began to write */
  onSend: (text: string, files: File[], asked?: string) => Promise<boolean>;
  onStop: () => void;
  /** Whenever this changes to something else, the user goes on in the text. */
  focusOn?: unknown;
  /** What the text becomes then, unless the user has begun one */
  proposal?: string;
  /** Whenever this changes to something else, the message is sent, if there is anything to send. */
  sendOn?: unknown;
  /** What the message is about, as points of a list */
  about?: ReactNode;
  /** Whether that says something without a text, too */
  saysMore?: boolean;
  /** Choices for the message, below it */
  children: ReactNode;
};

export function Composer(props: Props) {
  const { place, placeholder, initialText = "", expert, project, running, disabled } = props;
  const { earlier, asked, onSend, onStop, focusOn, proposal, sendOn, about, saysMore = false, children } = props;
  const texts = useTexts().composer;
  const { text, files, setText, setFiles, drop } = useDraft(place, initialText);
  const [sending, setSending] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const hasContent = text.trim() !== "" || files.length > 0 || saysMore;
  const voice = useVoice({ area, text, onText: setText, expert, project });
  const recall = useRecall({ area, place, text, setText, earlier });
  const isSpeaking = voice.phase === "recording" || voice.phase === "working";
  // Another question can come up while the user still answers the one before.
  const isWriting = hasContent || voice.phase !== "idle";
  const askedBefore = useRef<string>(undefined);
  useEffect(() => {
    if (!isWriting) askedBefore.current = asked;
  }, [isWriting, asked]);
  const canSend = !disabled && !sending && !isSpeaking && hasContent;

  function attach(list: FileList) {
    // A FileList changes with the next choice, so copy it first.
    const added = [...list];
    setFiles((files) => [...files, ...added]);
  }

  // Files can be dropped anywhere. By default the browser would leave the page to open them.
  useEffect(() => {
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      // With two conversations on the page, only the one that the file is dropped on takes it.
      const isOnlyOne = document.querySelectorAll(".composer").length === 1;
      if (!isOnlyOne && !form.current!.closest(".half")!.contains(event.target as Node)) return;
      if (event.dataTransfer) attach(event.dataTransfer.files);
    };
    addEventListener("dragover", onDragOver);
    addEventListener("drop", onDrop);
    return () => {
      removeEventListener("dragover", onDragOver);
      removeEventListener("drop", onDrop);
    };
  }, []);

  useEffect(() => {
    if (!focusOn) return;
    if (proposal) setText((text) => (text.trim() ? text : proposal));
    area.current!.focus();
  }, [focusOn]);

  function onPaste(event: ClipboardEvent) {
    // Copies from apps such as Excel also carry an image. Prefer the text if there is any.
    const { clipboardData } = event;
    if (clipboardData.files.length === 0 || clipboardData.getData("text/plain")) return;
    event.preventDefault();
    attach(clipboardData.files);
  }

  async function submit() {
    if (!canSend) return;
    setSending(true);
    if (await onSend(text, files, askedBefore.current)) {
      drop(text, files);
      recall.finish();
    }
    setSending(false);
  }

  useEffect(() => {
    if (sendOn) void submit();
  }, [sendOn]);

  function onKeyDown(event: KeyboardEvent) {
    if (!isSpeaking && recall.onKeyDown(event)) {
      event.preventDefault();
      voice.dropNote();
      // Otherwise the earlier message would count as a correction of what was said.
      voice.forget();
    }
    if (!isEnter(event)) return;
    event.preventDefault();
    if (voice.phase === "recording") void voice.finish();
    else void submit();
  }

  return (
    <form
      ref={form}
      className="composer"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || voice.phase !== "recording") return;
        event.stopPropagation();
        voice.discard();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="entry">
        <VoiceBar voice={voice} />
        <ul className="files">
          {files.map((file, index) => (
            <li key={index} className="file">
              {file.name}
              <button
                type="button"
                aria-label={texts.detach(file.name)}
                onClick={() => setFiles((files) => files.filter((other) => other !== file))}
              >
                ×
              </button>
            </li>
          ))}
          {about}
        </ul>
        <input
          ref={filePicker}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) attach(event.target.files);
            // Lets the user choose the same file again.
            event.target.value = "";
          }}
        />
        <button
          type="button"
          className="icon"
          aria-label={texts.attach}
          title={texts.attach}
          onClick={() => filePicker.current?.click()}
        >
          <Icon path="M9 3v12M3 9h12" />
        </button>
        <textarea
          ref={area}
          autoFocus
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label={texts.label}
          onChange={({ target }) => {
            voice.dropNote();
            setText(target.value);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        <VoiceButton voice={voice} disabled={sending} />
        {running && (
          <button
            type="button"
            className={hasContent ? "icon" : "icon main"}
            aria-label={texts.stop}
            title={texts.stop}
            onClick={onStop}
          >
            <Icon path="M5 5h8v8H5z" filled />
          </button>
        )}
        {(!running || hasContent) && (
          <button
            type="submit"
            className="icon main"
            aria-label={texts.send}
            title={texts.send}
            disabled={!canSend}
          >
            <Icon path="M9 15V3M4 8l5-5 5 5" />
          </button>
        )}
      </div>
      <VoiceNotes voice={voice} />
      <div className="choices">
        {children}
        <VoicePlace voice={voice} />
      </div>
    </form>
  );
}

function Icon({ path, filled = false }: { path: string; filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 18 18"
      width="18"
      height="18"
      fill={filled ? "currentColor" : "none"}
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}
