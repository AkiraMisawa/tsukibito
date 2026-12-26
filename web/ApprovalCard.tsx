import type { Approval, Decision } from "../shared/chat.ts";

type Props = { approval: Approval; onAnswer: (decision: Decision) => void };

export function ApprovalCard({ approval, onAnswer }: Props) {
  const { text, content, scope } = approval;
  return (
    <section className="approval" aria-label="確認">
      <p>{text}</p>
      <pre className="content">{content}</pre>
      <div className="choices">
        <button type="button" onClick={() => onAnswer("once")}>
          {scope ? "今回だけ許可" : "許可"}
        </button>
        {scope && (
          <button type="button" className="quiet" onClick={() => onAnswer("session")}>
            この会話では {scope} を許可
          </button>
        )}
        <button type="button" className="quiet" onClick={() => onAnswer("deny")}>
          断る
        </button>
      </div>
    </section>
  );
}
