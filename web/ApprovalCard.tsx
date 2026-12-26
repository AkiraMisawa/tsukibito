import type { Approval, Decision } from "../shared/chat.ts";

type Props = {
  approval: Approval;
  /** 専門家が尋ねているときの、その名前 */
  from?: string;
  onAnswer: (decision: Decision) => void;
};

export function ApprovalCard({ approval, from, onAnswer }: Props) {
  const { text, content, scope } = approval;
  return (
    <section className="approval" aria-label="確認">
      <p>{from ? `${from}から: ${text}` : text}</p>
      <pre className="content">{content}</pre>
      <div className="choices">
        <button type="button" onClick={() => onAnswer("once")}>
          {scope ? "今回だけ許可" : "許可"}
        </button>
        {scope && (
          <button type="button" className="quiet" onClick={() => onAnswer("session")}>
            {from ? "この依頼" : "この会話"}では {scope} を許可
          </button>
        )}
        <button type="button" className="quiet" onClick={() => onAnswer("deny")}>
          断る
        </button>
      </div>
    </section>
  );
}
