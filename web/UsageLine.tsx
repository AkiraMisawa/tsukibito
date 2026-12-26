import type { Usage } from "../shared/chat.ts";
import { useLanguage, useTexts } from "./language.ts";

/** How much this conversation has exchanged with which models */
export function UsageLine({ usage }: { usage: Usage }) {
  const { input, cached, output, credits, models } = usage;
  const language = useLanguage();
  const texts = useTexts().usage;
  const format = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 2 });
  const parts = [
    texts.tokens(format(input + output)),
    ...(credits > 0 ? [texts.credits(format(credits))] : []),
    ...models,
  ];
  return (
    <span className="usage" title={texts.detail(format(input), format(cached), format(output))}>
      {parts.join(" · ")}
    </span>
  );
}
