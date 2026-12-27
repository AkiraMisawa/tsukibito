import { lazy, Suspense, useEffect, useState, type ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";
import { useTexts } from "./language.ts";

const CodeColours = lazy(() => import("./CodeColours.tsx"));

const COPIED_MS = 2000;

/** Code in the colours of its language, with a button that copies it */
export function CodeBlock({ node }: ComponentProps<"pre"> & ExtraProps) {
  const texts = useTexts().chats;
  const [copied, setCopied] = useState(false);
  const { code, language } = readCode(node!);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
  }

  const label = copied ? texts.copied : texts.copyCode;
  return (
    <div className="code">
      <pre>
        <code>
          {language ? (
            <Suspense fallback={code}>
              <CodeColours code={code} language={language} />
            </Suspense>
          ) : (
            code
          )}
        </code>
      </pre>
      <button type="button" className="icon" aria-label={label} title={label} onClick={() => void copy()}>
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
          <path d={copied ? "M4 10.5l4 4 8-9" : "M7 7h10v10H7zM13 7V3H3v10h4"} />
        </svg>
      </button>
    </div>
  );
}

/** Without the line break at the end, or a terminal would run the last line as soon as it is pasted */
function readCode(pre: NonNullable<ExtraProps["node"]>) {
  const code = pre.children[0]!;
  if (code.type !== "element") throw new Error("A block of code without code");
  const text = code.children.map((child) => (child.type === "text" ? child.value : "")).join("");
  const [name] = (code.properties.className as string[] | undefined) ?? [];
  return { code: text.replace(/\n$/, ""), language: name?.replace(/^language-/, "").toLowerCase() };
}
