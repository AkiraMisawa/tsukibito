import type { FileChange, PublishedChange, Question } from "../shared/chat.ts";
import { Findings } from "./Findings.tsx";
import { useTexts } from "./language.ts";
import { ReplyText } from "./ReplyText.tsx";
import { TestResults } from "./TestResults.tsx";

/** Up to this many files are open from the beginning. */
export const FEW_FILES = 3;

type Proposal = Extract<Question, { kind: "change" }>;

/** Everything that would be published */
export function ProposedChange({ proposal }: { proposal: Proposal }) {
  const texts = useTexts().change;
  const { title, description, structure, checks, tests, files, base, takesIn, conflicts } = proposal;
  const isOpen = ({ path }: FileChange) => files.length <= FEW_FILES || conflicts.includes(path);
  return (
    <>
      <TestResults tests={tests} />
      <h4>{title}</h4>
      <div className="message assistant">
        <ReplyText text={description} writing={false} />
      </div>
      <Findings structure={structure} checks={checks} />
      {takesIn && <p className="small dim">{texts.takesIn(base)}</p>}
      {conflicts.length > 0 && <p className="notice">{texts.conflicts(conflicts)}</p>}
      <div className="changed-files">
        {files.map((file) => (
          <ChangedFile key={file.path} file={file} open={isOpen(file)} />
        ))}
      </div>
    </>
  );
}

export function ChangedFile({ file, open }: { file: FileChange; open: boolean }) {
  const texts = useTexts().change;
  const { path, added, removed, content } = file;
  return (
    <details open={open}>
      <summary>
        <span className="path">{path}</span>
        <span className="count plus">+{added}</span>
        <span className="count minus">-{removed}</span>
      </summary>
      {content === null ? <p className="dim">{texts.tooLong}</p> : <Difference text={content} />}
    </details>
  );
}

/** What was published, in the conversation */
export function ChangeLine({ title, change }: { title: string; change: PublishedChange }) {
  const allTexts = useTexts();
  const texts = allTexts.change;
  const { repository, branch, url, opened, unasked } = change;
  const broken = unasked?.checks.filter(({ verdict }) => verdict === "broken").length ?? 0;
  return (
    <div className="published">
      <p>{title}</p>
      <p className="path dim">{`${repository}: ${branch}`}</p>
      {url ? (
        <a className="button" href={url} target="_blank" rel="noreferrer">
          {opened ? texts.see : texts.open}
        </a>
      ) : (
        <p className="dim">{texts.onlyBranch}</p>
      )}
      {unasked && (
        <details>
          <summary>
            {texts.unasked}
            {broken > 0 && <strong className="alert"> {allTexts.review.verdicts.broken(broken)}</strong>}
          </summary>
          <TestResults tests={unasked.tests} />
          <Findings structure={unasked.structure} checks={unasked.checks} />
        </details>
      )}
      {unasked && unasked.conflicts.length > 0 && <p className="notice">{texts.conflicts(unasked.conflicts)}</p>}
    </div>
  );
}

/** Lines with their marks at the start */
export function Difference({ text }: { text: string }) {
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
