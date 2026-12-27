import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useTexts } from "./language.ts";

type Props = {
  /** Says who will get the message */
  placeholder: string;
  initialText?: string;
  running: boolean;
  disabled: boolean;
  onSend: (text: string, files: File[]) => Promise<boolean>;
  onStop: () => void;
  /** Choices for the message, below it */
  children: ReactNode;
};

export function Composer(props: Props) {
  const { placeholder, initialText = "", running, disabled, onSend, onStop, children } = props;
  const texts = useTexts().composer;
  const [text, setText] = useState(initialText);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const hasContent = text.trim() !== "" || files.length > 0;
  const canSend = !disabled && !sending && hasContent;

  function attach(list: FileList) {
    // A FileList changes with the next choice, so copy it first.
    const added = [...list];
    setFiles((current) => [...current, ...added]);
  }

  // Files can be dropped anywhere. By default the browser would leave the page to open them.
  useEffect(() => {
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      // With two conversations on the page, only the one that the file is dropped on takes it.
      const half = form.current!.closest(".half");
      if (half && !half.contains(event.target as Node)) return;
      if (event.dataTransfer) attach(event.dataTransfer.files);
    };
    addEventListener("dragover", onDragOver);
    addEventListener("drop", onDrop);
    return () => {
      removeEventListener("dragover", onDragOver);
      removeEventListener("drop", onDrop);
    };
  }, []);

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
    if (await onSend(text, files)) {
      // Keeps what the user has typed or attached since then.
      setText((current) => (current.startsWith(text) ? current.slice(text.length) : current));
      setFiles((current) => current.filter((file) => !files.includes(file)));
    }
    setSending(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    // Enter that confirms IME input must not send. In Safari isComposing is false at that moment.
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    if (event.key !== "Enter" || event.shiftKey || composing) return;
    event.preventDefault();
    void submit();
  }

  return (
    <form
      ref={form}
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="pill">
        {files.length > 0 && (
          <ul className="files">
            {files.map((file, index) => (
              <li key={index} className="file">
                {file.name}
                <button
                  type="button"
                  aria-label={texts.detach(file.name)}
                  onClick={() => setFiles(files.filter((other) => other !== file))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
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
          className="round"
          aria-label={texts.attach}
          title={texts.attach}
          onClick={() => filePicker.current?.click()}
        >
          <Icon path="M9 3v12M3 9h12" />
        </button>
        <textarea
          autoFocus
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label={texts.label}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        {running && (
          <button
            type="button"
            className={hasContent ? "round" : "round main"}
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
            className="round main"
            aria-label={texts.send}
            title={texts.send}
            disabled={!canSend}
          >
            <Icon path="M9 15V3M4 8l5-5 5 5" />
          </button>
        )}
      </div>
      <div className="choices">{children}</div>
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
