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
  initialText?: string;
  running: boolean;
  disabled: boolean;
  onSend: (text: string, files: File[]) => Promise<boolean>;
  onStop: () => void;
  children: ReactNode;
};

export function Composer({ initialText = "", running, disabled, onSend, onStop, children }: Props) {
  const texts = useTexts().composer;
  const [text, setText] = useState(initialText);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const canSend =
    !disabled && !running && !sending && (text.trim() !== "" || files.length > 0);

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
      setText("");
      setFiles([]);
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
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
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
      <textarea
        autoFocus
        rows={1}
        value={text}
        placeholder={texts.placeholder}
        aria-label={texts.label}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      <div className="controls">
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
        <button type="button" className="quiet" onClick={() => filePicker.current?.click()}>
          {texts.attach}
        </button>
        {children}
        {running ? (
          <button type="button" onClick={onStop}>
            {texts.stop}
          </button>
        ) : (
          <button type="submit" disabled={!canSend}>
            {texts.send}
          </button>
        )}
      </div>
    </form>
  );
}
