import { useEffect, useState } from "react";
import { useTexts } from "./language.ts";

const COPIED_MS = 2000;

type Props = {
  label: string;
  copy: () => void | Promise<void>;
  onError?: (error: unknown) => void;
};

/** Says for a moment that it has copied */
export function CopyButton({ label, copy, onError }: Props) {
  const texts = useTexts().chats;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copyNow() {
    await copy();
    setCopied(true);
  }

  const name = copied ? texts.copied : label;
  return (
    <button
      type="button"
      className="icon"
      aria-label={name}
      title={name}
      onClick={() => void copyNow().catch(onError)}
    >
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
        <path d={copied ? "M4 10.5l4 4 8-9" : "M7 7h10v10H7zM13 7V3H3v10h4"} />
      </svg>
    </button>
  );
}
