import { lazy, Suspense, useState } from "react";
import type { ChangedText, Compared, FileChange, PublishedChange, Question } from "../shared/chat.ts";
import { fetchTexts } from "./api.ts";
import { FileLine } from "./FileLine.tsx";
import { Findings } from "./Findings.tsx";
import { useTexts } from "./language.ts";
import { ReplyText } from "./ReplyText.tsx";
import { SeenBox } from "./SeenBox.tsx";
import { UnseenInPatch } from "./Unseen.tsx";
import { useSeen, type SeenState } from "./useSeen.ts";
import { VerificationResults } from "./VerificationResults.tsx";

// It comes with a large library.
const PatchDifference = lazy(() => import("./PatchDifference.tsx"));

/** Up to this many files are open from the beginning. */
export const FEW_FILES = 3;

type Proposal = Extract<Question, { kind: "change" }>;

type ProposedProps = {
  /** The conversation whose copy has it */
  chatId: string;
  proposal: Proposal;
  /** The condition whose evidence is beside the conversation */
  shown?: string;
  onCondition?: (id: string) => void;
};

/** Everything that would be published */
export function ProposedChange({ chatId, proposal, shown, onCondition }: ProposedProps) {
  const texts = useTexts().change;
  const { repository, title, description, structure, checks, verification, listed, files, base, takesIn, conflicts } = proposal;
  const isOpen = ({ path }: FileChange) => files.length <= FEW_FILES || conflicts.includes(path);
  const seen = useSeen(chatId);
  return (
    <>
      <VerificationResults {...{ verification, shown }} onShow={onCondition} />
      <h4>{title}</h4>
      <div className="message assistant">
        <ReplyText text={description} writing={false} />
        {listed && (
          <details>
            <summary className="small dim">{texts.listed}</summary>
            <ReplyText text={listed} writing={false} />
          </details>
        )}
      </div>
      <Findings structure={structure} checks={checks} />
      {takesIn && <p className="small dim">{texts.takesIn(base)}</p>}
      {conflicts.length > 0 && <p className="notice">{texts.conflicts(conflicts)}</p>}
      <div className="changed-files">
        {files.map((file) => {
          const key = `${repository}/${file.path}`;
          return (
            <ChangedFile
              key={file.path}
              file={file}
              open={isOpen(file)}
              load={(texts) => fetchTexts(chatId, repository, texts)}
              seen={{ state: seen.stateOf(key, file), toggle: () => seen.toggle(key, file) }}
            />
          );
        })}
      </div>
    </>
  );
}

type FileProps = {
  file: FileChange;
  open: boolean;
  /** Gets the whole texts, where the app can */
  load?: (texts: ChangedText) => Promise<Compared | null>;
  /** Whether the user has seen it, where that is remembered. The mark closes it */
  seen?: { state: SeenState; toggle: () => void };
};

export function ChangedFile({ file, open, load, seen }: FileProps) {
  const { change: { tooLong }, changes: { sameText } } = useTexts();
  const { path, state, texts, content } = file;
  const isSeen = seen?.state === "seen";
  const [isOpen, setIsOpen] = useState(open && !isSeen);
  return (
    <details open={isOpen} onToggle={({ currentTarget }) => setIsOpen(currentTarget.open)}>
      <summary>
        <span>
          <FileLine file={file} seen={isSeen ? null : seen?.state}>
            {seen && (
              <SeenBox
                path={path}
                isSeen={isSeen}
                onToggle={() => {
                  seen.toggle();
                  setIsOpen(isSeen);
                }}
              />
            )}
          </FileLine>
        </span>
      </summary>
      {isOpen && content === null && <p className="dim">{tooLong}</p>}
      {/* It has only moved. */}
      {isOpen && content === "" && <p className="dim">{sameText}</p>}
      {isOpen && content && <UnseenInPatch patch={content} />}
      {isOpen && content && (
        <Suspense fallback={<Difference text={content} />}>
          <PatchDifference path={path} patch={content} load={load && texts && state === "changed" ? () => load(texts) : undefined} />
        </Suspense>
      )}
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
          {unasked.verification && <VerificationResults verification={unasked.verification} />}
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
