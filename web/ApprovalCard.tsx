import type { Approval, Decision, Question } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { useLanguage, useTexts } from "./language.ts";
import { describeTrigger } from "./triggerTexts.ts";

type Props = { approval: Approval; onAnswer: (decision: Decision) => void };

export function ApprovalCard({ approval, onAnswer }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.approval;
  const { subject, allowAll } = present(approval, texts);
  return (
    <section className="approval" aria-label={texts.label}>
      <h3>{ask(approval, allTexts)}</h3>
      {subject && <p className="subject">{subject}</p>}
      <Content question={approval} />
      <div className="choices">
        <button type="button" className="main" onClick={() => onAnswer("once")}>
          {allowAll ? texts.allowOnce : texts.allow}
        </button>
        {allowAll && (
          <button type="button" onClick={() => onAnswer("session")}>
            {allowAll}
          </button>
        )}
        <button type="button" onClick={() => onAnswer("deny")}>
          {texts.deny}
        </button>
      </div>
    </section>
  );
}

/** The question in one sentence */
export function ask(question: Question, { approval: texts }: Texts): string {
  switch (question.kind) {
    case "page":
      return texts.page;
    case "tool":
      return texts.tool;
    case "write":
      return texts.write;
    case "expert":
      return texts.expert(question.name);
    case "trigger":
      return texts.trigger(question.name);
  }
}

type Presentation = {
  /** What it is about: a file, an address or a tool */
  subject?: string;
  /** Label for allowing the same thing in the whole conversation, where that is possible */
  allowAll?: string;
};

function present(question: Question, texts: Texts["approval"]): Presentation {
  switch (question.kind) {
    case "page":
      return { subject: question.url, allowAll: texts.allowPage(question.site) };
    case "tool": {
      const { server, tool } = question;
      return { subject: `${server} / ${tool}`, allowAll: texts.allowTool(tool) };
    }
    case "write":
      return { subject: question.files.join(", "), allowAll: texts.allowWrite };
    case "expert":
      return {};
    case "trigger":
      return { subject: question.trigger.title };
  }
}

function Content({ question }: { question: Question }) {
  const texts = useTexts();
  const language = useLanguage();
  switch (question.kind) {
    case "page":
      return null;
    case "tool":
      return <pre className="content">{question.input}</pre>;
    case "expert":
      return <pre className="content">{question.content}</pre>;
    case "write":
      return <Difference text={question.content} />;
    case "trigger":
      return (
        <>
          <ul>
            {describeTrigger(question.trigger, texts, language).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="order">{question.trigger.message}</p>
        </>
      );
  }
}

/** A new file, or the difference to the current one with its marks at the start of the lines */
function Difference({ text }: { text: string }) {
  if (!text.startsWith("@@")) return <pre className="content">{text}</pre>;
  const looks: Record<string, string> = { "+": "plus", "-": "minus", "@": "place" };
  return (
    <pre className="content lines">
      {text.split("\n").map((line, index) => (
        <span key={index} className={looks[line[0] ?? ""]}>
          {`${line}\n`}
        </span>
      ))}
    </pre>
  );
}
