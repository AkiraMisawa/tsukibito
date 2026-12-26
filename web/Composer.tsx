import { useState, type KeyboardEvent, type ReactNode } from "react";

type Props = {
  running: boolean;
  disabled: boolean;
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
  children: ReactNode;
};

export function Composer({ running, disabled, onSend, onStop, children }: Props) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const canSend = !disabled && !running && !sending && text.trim() !== "";

  async function submit() {
    if (!canSend) return;
    setSending(true);
    if (await onSend(text)) setText("");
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
      <textarea
        autoFocus
        rows={1}
        value={text}
        placeholder="メッセージを入力(Shift+Enterで改行)"
        aria-label="メッセージ"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="controls">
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
