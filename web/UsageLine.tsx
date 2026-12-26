import type { Usage } from "../shared/chat.ts";

const format = (value: number) => value.toLocaleString("ja-JP", { maximumFractionDigits: 2 });

/** この会話でモデルとやり取りした量 */
export function UsageLine({ usage: { input, cached, output, credits } }: { usage: Usage }) {
  return (
    <p className="usage">
      この会話のトークン: 送信 {format(input)}(うち割引 {format(cached)})、返答 {format(output)}
      {credits > 0 && `、${format(credits)} AIクレジット`}
    </p>
  );
}
