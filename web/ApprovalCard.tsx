import type { Approval, Decision } from "../shared/chat.ts";

type Props = { approval: Approval; onAnswer: (decision: Decision) => void };

export function ApprovalCard({ approval, onAnswer }: Props) {
  return (
    <section className="approval" aria-label="確認">
      <p>このページを開いてもいいですか?</p>
      <p className="url">{approval.url}</p>
      <div className="choices">
        <button type="button" onClick={() => onAnswer("once")}>
          今回だけ許可
        </button>
        <button type="button" className="quiet" onClick={() => onAnswer("session")}>
          この会話では {approval.site} を許可
        </button>
        <button type="button" className="quiet" onClick={() => onAnswer("deny")}>
          断る
        </button>
      </div>
    </section>
  );
}
