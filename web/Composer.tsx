import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

type Props = {
  initialText?: string;
  running: boolean;
  disabled: boolean;
  onSend: (text: string, files: File[]) => Promise<boolean>;
  onStop: () => void;
  children: ReactNode;
};

export function Composer({ initialText = "", running, disabled, onSend, onStop, children }: Props) {
  const [text, setText] = useState(initialText);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const filePicker = useRef<HTMLInputElement>(null);
  const canSend =
    !disabled && !running && !sending && (text.trim() !== "" || files.length > 0);

  function attach(list: FileList) {
    // FileListは選び直すと中身が変わるので、先に写しておく。
    const added = [...list];
    setFiles((current) => [...current, ...added]);
  }

  // 画面のどこに落としても添付にする。既定の動きのままだと、ファイルを開いて画面が移ってしまう。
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
    // Excelなどからの貼り付けには画像も付いてくるので、文章があればそちらを優先する。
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
    // 日本語の変換を確定するEnterでは送らない。Safariは確定時にisComposingがfalseになる。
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
                aria-label={`${file.name} を外す`}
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
        placeholder="メッセージを入力(Shift+Enterで改行)"
        aria-label="メッセージ"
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
            // 同じファイルをもう一度選べるように空に戻す。
            event.target.value = "";
          }}
        />
        <button type="button" className="quiet" onClick={() => filePicker.current?.click()}>
          添付
        </button>
        {children}
        {running ? (
          <button type="button" onClick={onStop}>
            止める
          </button>
        ) : (
          <button type="submit" disabled={!canSend}>
            送る
          </button>
        )}
      </div>
    </form>
  );
}
