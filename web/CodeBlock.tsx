import { lazy, Suspense, type ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";
import { CopyButton } from "./CopyButton.tsx";
import { useTexts } from "./language.ts";

const CodeColours = lazy(() => import("./CodeColours.tsx"));

/** Code in the colours of its language, with a button that copies it */
export function CodeBlock({ node }: ComponentProps<"pre"> & ExtraProps) {
  const texts = useTexts().chats;
  const { code, language } = readCode(node!);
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
      <CopyButton label={texts.copyCode} copy={() => navigator.clipboard.writeText(code)} />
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
