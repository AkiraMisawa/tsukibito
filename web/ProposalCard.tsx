import { useState, type ReactNode } from "react";
import type { ProposalAnswer } from "../shared/improvements.ts";
import type { AnsweredProposal } from "./api.ts";
import { useTexts } from "./language.ts";

export type ProposalActions = { onChange: () => Promise<void>; onError: (error: unknown) => void };
type Props = ProposalActions & {
  /** What the request will be called */
  title: string;
  question: string;
  happened: string;
  /** Why, and what would change, for whoever knows nothing about it */
  children: ReactNode;
  text: string;
  never: string;
  hint: string;
  onAnswer: (said: AnsweredProposal) => Promise<void>;
};

/** Something that the app proposes by itself. The expert gets exactly the text that the user sees here. */
export function ProposalCard(props: Props) {
  const { title, question, happened, children, text, never, hint, onAnswer, onChange, onError } = props;
  const texts = useTexts().proposal;
  const [isSent, setIsSent] = useState(false);

  async function answer(answer: ProposalAnswer) {
    setIsSent(true);
    try {
      await onAnswer({ answer, title, text });
      await onChange();
    } catch (error) {
      setIsSent(false);
      onError(error);
    }
  }

  const choose = (choice: ProposalAnswer, label: string, className?: string) => (
    <button type="button" className={className} disabled={isSent} onClick={() => void answer(choice)}>
      {label}
    </button>
  );
  return (
    <section className="approval" aria-label={title}>
      <h3>{question}</h3>
      <p>{happened}</p>
      {children}
      <h4>{texts.content}</h4>
      <pre className="content">{text}</pre>
      <div className="choices">
        {choose("ask", texts.ask, "main")}
        {choose("later", texts.later)}
        {choose("never", never)}
      </div>
      <p className="dim small">{hint}</p>
    </section>
  );
}
