import type { Usage } from "../shared/chat.ts";
import { useLanguage, useTexts } from "./language.ts";
import { formatDollars, formatRoughly } from "./usageTable.ts";

/** How much this conversation has exchanged with which models. The exact numbers are in its title. */
export function UsageLine({ usage }: { usage: Usage }) {
  const { input, cached, output, credits, unreported = 0, dollars = 0, models } = usage;
  const language = useLanguage();
  const texts = useTexts().usage;
  const format = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 2 });
  const parts = [
    texts.tokens(formatRoughly(input + output, language)),
    ...(credits > 0 ? [(unreported ? texts.creditsAtLeast : texts.credits)(format(credits))] : []),
    ...(credits === 0 && unreported ? [texts.creditsUnknown] : []),
    ...(dollars > 0 ? [texts.dollars(formatDollars(dollars, 3))] : []),
    ...models,
  ];
  return (
    <span className="usage" title={texts.detail(format(input), format(cached), format(output))}>
      {parts.join(" · ")}
    </span>
  );
}
