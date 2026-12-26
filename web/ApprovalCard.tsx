import type { Approval, Decision, Question } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { useLanguage, useTexts } from "./language.ts";
import { describeTrigger } from "./triggerTexts.ts";

type Props = {
  approval: Approval;
  /** Name of the expert, if an expert is asking */
  from?: string;
  onAnswer: (decision: Decision) => void;
};

export function ApprovalCard({ approval, from, onAnswer }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.approval;
  const language = useLanguage();
  const { question, content, allowAll } = present(approval, allTexts, language);
  return (
    <section className="approval" aria-label={texts.label}>
      <p>{from ? texts.from(from, question) : question}</p>
      <pre className="content">{content}</pre>
      <div className="choices">
        <button type="button" onClick={() => onAnswer("once")}>
          {allowAll ? texts.allowOnce : texts.allow}
        </button>
        {allowAll && (
          <button type="button" className="quiet" onClick={() => onAnswer("session")}>
            {allowAll}
          </button>
        )}
        <button type="button" className="quiet" onClick={() => onAnswer("deny")}>
          {texts.deny}
        </button>
      </div>
    </section>
  );
}

type Presentation = {
  question: string;
  content: string;
  /** Label for allowing the same thing in the whole conversation, where that is possible */
  allowAll?: string;
};

function present(question: Question, allTexts: Texts, language: string): Presentation {
  const texts = allTexts.approval;
  switch (question.kind) {
    case "page": {
      const { url, site } = question;
      return { question: texts.page, content: url, allowAll: texts.allowPage(site) };
    }
    case "tool": {
      const { server, tool, input } = question;
      return {
        question: texts.tool(tool, server),
        content: input,
        allowAll: texts.allowTool(tool),
      };
    }
    case "write": {
      const { files, content } = question;
      return { question: texts.write(files.join(", ")), content, allowAll: texts.allowWrite };
    }
    case "expert":
      return { question: texts.expert(question.name), content: question.content };
    case "trigger": {
      const { trigger, name } = question;
      const { title, message } = trigger;
      const lines = [title, ...describeTrigger(trigger, allTexts.triggers, language), "", message];
      return { question: texts.trigger(name), content: lines.join("\n") };
    }
  }
}
