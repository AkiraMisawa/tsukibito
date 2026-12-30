import { useState } from "react";
import type { Approval, Decision, Question } from "../shared/chat.ts";
import { isUnverified } from "../shared/conditions.ts";
import type { Texts } from "../shared/locales/index.ts";
import { targetOf } from "../shared/permissions.ts";
import { LONGEST_ANSWER, plainYes } from "../shared/yesNo.ts";
import { WantedEdits } from "./AppEdits.tsx";
import { ask } from "./approvalTexts.ts";
import { Difference, ProposedChange } from "./ChangeView.tsx";
import { SendAnswer } from "./InquiryCard.tsx";
import { isEnter } from "./enter.ts";
import { useLanguage, useTexts } from "./language.ts";
import { Said } from "./Said.tsx";
import { describeTrigger } from "./triggerTexts.ts";
import { useUnfinished } from "./unfinished.ts";

type Props = {
  approval: Approval;
  /** The conversation that it belongs to */
  chatId: string;
  /** `said` is what the user says with a refusal */
  onAnswer: (decision: Decision, said?: string) => void;
  /** The condition whose evidence is beside the conversation, and how another one gets there. Missing elsewhere */
  shown?: string;
  onCondition?: (id: string) => void;
};

export function ApprovalCard({ approval, chatId, onAnswer, shown, onCondition }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.approval;
  const { doubt, eachTime, isFinal, below } = approval;
  /** How much the user allows for good */
  const [range, setRange] = useState<"always" | "below">("always");
  const why = useUnfinished(`${chatId} approval ${approval.id}`, "");
  const [isExplaining, setIsExplaining] = useState(why.value !== "");
  const said = why.value.trim();
  function refuse() {
    onAnswer("deny", said);
    why.finish();
  }
  const { subject, ...lasting } = present(approval, texts, range === "below" ? below : undefined);
  const { allowAll, always } = eachTime ? { always: texts.eachTime } : lasting;
  const target = eachTime || isFinal ? null : targetOf(approval);
  const isRisky = approval.kind === "change" && isUnverified(approval.verification);
  const allow = isRisky ? allTexts.verification.allow : approval.kind === "signIn" ? texts.signedIn : allowAll || target?.repository ? texts.allowOnce : texts.allow;
  return (
    <section className="approval" aria-label={texts.label}>
      <h3>{ask(approval, allTexts)}</h3>
      {subject && <p className="subject">{subject}</p>}
      {doubt !== undefined && <p className="notice">{doubt === null ? texts.noJudgement : texts.doubt(doubt)}</p>}
      <Content question={approval} {...{ chatId, shown, onCondition }} />
      <div className="choices">
        <button type="button" className={isRisky ? undefined : "main"} onClick={() => onAnswer(plainYes(approval))}>
          {plainYes(approval) === "session" ? texts.allowForRequest : allow}
        </button>
        {allowAll && (
          <button type="button" onClick={() => onAnswer("session")}>
            {allowAll}
          </button>
        )}
        {target && (
          <span className="range">
            {below && approval.kind === "page" && (
              <select aria-label={texts.range} value={range} onChange={({ target }) => setRange(target.value as typeof range)}>
                <option value="always">{texts.onlySite(approval.site)}</option>
                <option value="below">{texts.allSites(below)}</option>
              </select>
            )}
            <button type="button" onClick={() => onAnswer(range)}>
              {target.repository ? texts.alwaysHere : texts.always}
            </button>
          </span>
        )}
        <button type="button" onClick={() => onAnswer("deny")}>
          {approval.kind === "signIn" ? texts.notSignedIn : texts.deny}
        </button>
        {!isExplaining && approval.kind !== "signIn" && (
          <button type="button" className="plain" onClick={() => setIsExplaining(true)}>
            {texts.explain}
          </button>
        )}
      </div>
      {isExplaining && (
        <div className="option own why">
          <input
            type="text"
            autoFocus
            maxLength={LONGEST_ANSWER}
            value={why.value}
            placeholder={texts.why}
            aria-label={texts.why}
            onChange={({ target }) => why.set(target.value)}
            onKeyDown={(event) => {
              if (isEnter(event) && said) refuse();
            }}
          />
          {said && <SendAnswer label={texts.denyWith} onClick={refuse} />}
        </div>
      )}
      {always && <p className="dim small">{isFinal ? texts.neverHere : always}</p>}
    </section>
  );
}

/** Whether the card can allow it in the whole conversation */
export const offersAll = (approval: Approval, { approval: texts }: Texts) => !approval.eachTime && !!present(approval, texts).allowAll;

type Presentation = {
  /** What it is about: a file, an address or a tool */
  subject?: string;
  /** Label for allowing the same thing in the whole conversation, where that is possible */
  allowAll?: string;
  /** What allowing it for good would mean, or why that isn't possible */
  always?: string;
};

/** `below` is set if the user wants to allow all of these sites for good */
function present(question: Question, texts: Texts["approval"], below?: string): Presentation {
  switch (question.kind) {
    case "page":
      return {
        subject: question.url,
        allowAll: texts.allowPage(question.site),
        always: targetOf(question) ? texts.alwaysPage(below ?? question.site) : undefined,
      };
    case "browser":
      if (question.does) return { subject: question.site, always: texts.browserEachTime };
      return {
        subject: question.url,
        allowAll: texts.allowForRequest,
        always: targetOf(question) ? `${texts.alwaysPage(question.site)} ${texts.browserEachTime}` : texts.browserEachTime,
      };
    case "signIn":
      return {};
    case "tool": {
      const { server, tool, readOnly } = question;
      return {
        subject: `${server} / ${tool}`,
        allowAll: texts.allowTool(tool),
        always: readOnly ? texts.alwaysTool(server) : texts.neverTool(server),
      };
    }
    case "write":
      return { subject: question.files.join(", "), allowAll: texts.allowWrite };
    case "expert":
    case "operation":
      return {};
    case "trigger":
      return { subject: question.trigger.title };
    case "comments":
      return { subject: question.title };
    case "repository":
      return { subject: question.address };
    case "command": {
      const { repository, inCopy } = question;
      if (!repository || !inCopy) return { subject: texts.commandRights };
      return { subject: texts.commandInCopy(repository.name), always: texts.alwaysCommand(repository.place) };
    }
    case "folder":
    case "network": {
      const { repository } = question;
      const subject = question.kind === "folder" ? question.path : question.site;
      return { subject, always: repository && texts.alwaysReach(repository.place) };
    }
    case "standard":
      return { subject: question.name };
    case "change":
      return {
        subject: texts.changeRoute(question),
        always: targetOf(question) ? texts.alwaysChange(question.place) : texts.neverUnverified,
      };
  }
}

function Content({ question, chatId, shown, onCondition }: { question: Question } & Omit<Props, "approval" | "onAnswer">) {
  const texts = useTexts();
  const language = useLanguage();
  switch (question.kind) {
    case "page":
    case "repository":
      return null;
    case "folder":
      return (
        <>
          <Said text={question.said} />
          <p className="small dim">{texts.approval.onlyReads}</p>
        </>
      );
    case "network":
      if (question.said) return <Said text={question.said} />;
      if (question.commands.length === 0) return null;
      return (
        <>
          <p className="small dim">{texts.approval.latestCommands}</p>
          <pre className="content">{question.commands.join("\n")}</pre>
        </>
      );
    case "browser":
      if (question.does) {
        return (
          <ul>
            {question.does.map(({ kind, on, text = "" }, index) => (
              <li key={index}>{texts.approval.deeds[kind](on, text)}</li>
            ))}
          </ul>
        );
      }
      return <p className="small dim">{question.signedIn ? texts.approval.browserSignedIn : texts.approval.browserReads}</p>;
    case "signIn":
      return <p className="small dim">{texts.approval.signInHint}</p>;
    case "tool":
      return <pre className="content">{question.input}</pre>;
    case "comments":
      return <p className="order">{texts.approval.commentsLimits(question.tokensPerDay, question.asksBefore)}</p>;
    case "expert":
      return <pre className="content">{question.content}</pre>;
    case "operation":
      return <WantedEdits edits={question.edits} actions={question.actions} />;
    case "command":
      return (
        <>
          <pre className="content">{question.inCopy ?? question.command}</pre>
          <Said text={question.said} />
        </>
      );
    case "write":
      // A new file has no marks.
      if (question.content.startsWith("@@")) return <Difference text={question.content} />;
      return <pre className="content">{question.content}</pre>;
    case "standard":
      return (
        <>
          <p className="order">{question.item}</p>
          <p className="small dim">{question.repositories?.join(", ") ?? texts.standards.everywhere}</p>
          {question.linter && <p className="notice">{texts.approval.linter(question.linter)}</p>}
        </>
      );
    case "change":
      return <ProposedChange proposal={question} {...{ chatId, shown, onCondition }} />;
    case "trigger":
      return (
        <>
          <ul>
            {describeTrigger(question.trigger, texts, language).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="order">{question.trigger.message}</p>
          {question.replaces && <p className="small dim">{texts.approval.replaces(question.replaces)}</p>}
        </>
      );
  }
}
