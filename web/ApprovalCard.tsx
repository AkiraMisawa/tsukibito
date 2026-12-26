import type { Approval, Decision } from "../shared/chat.ts";

type Props = { approval: Approval; onAnswer: (decision: Decision) => void };

export function ApprovalCard({ approval, onAnswer }: Props) {
  const { question, content, scope } = describe(approval);
  return (
    <section className="approval" aria-label="確認">
      <p>{question}</p>
      <pre className="content">{content}</pre>
      <div className="choices">
        <button type="button" onClick={() => onAnswer("once")}>
          今回だけ許可
        </button>
        <button type="button" className="quiet" onClick={() => onAnswer("session")}>
          この会話では {scope} を許可
        </button>
        <button type="button" className="quiet" onClick={() => onAnswer("deny")}>
          断る
        </button>
      </div>
    </section>
  );
}

function describe(approval: Approval) {
  switch (approval.kind) {
    case "page":
      return {
        question: "このページを開いてもいいですか?",
        content: approval.url,
        scope: approval.site,
      };
    case "tool":
      return {
        question: `${approval.server} の ${approval.tool} を実行してもいいですか?`,
        content: approval.input,
        scope: approval.tool,
      };
  }
}
