import { useEffect, useState } from "react";
import type { ChatSummary, FileChange } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { decisions, hasPlace, type ReviewDecision, type ReviewView } from "../shared/reviews.ts";
import {
  addReviewComment,
  changeReviewComment,
  changeReviewSummary,
  deleteReviewComment,
  fetchReview,
  sendReview,
  toProblem,
} from "./api.ts";
import { Findings } from "./Findings.tsx";
import { useTexts } from "./language.ts";
import { ReplyText } from "./ReplyText.tsx";
import { CommentCard, Editor, ReviewFile, type CommentActions } from "./ReviewDifference.tsx";
import { Talk, type TalkProps } from "./Talk.tsx";

/** With more lines than this, files without a comment begin closed. */
const MANY_LINES = 1500;

type Props = { chat: ChatSummary } & Pick<
  TalkProps,
  "overview" | "models" | "settings" | "onStart" | "onChange"
>;

/** What a pull request changes, with the drafts, and beside it the conversation with the review agent */
export function ReviewPage({ chat, ...rest }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.review;
  const { id, request } = chat;
  const [review, setReview] = useState<ReviewView | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [talkProblem, setTalkProblem] = useState<Problem | null>(null);
  /** Whether a narrow window shows the conversation. A wide one always does */
  const [talking, setTalking] = useState(false);

  const reload = async () => setReview(await fetchReview(id));
  const { version } = request!.review!;
  useEffect(() => void reload().catch((error) => setProblem(toProblem(error))), [version]);

  /** Does something to the review and shows the outcome. Throws if it fails, after it has said why. */
  async function act(work: Promise<void>): Promise<void> {
    setProblem(null);
    try {
      await work;
      await reload();
    } catch (error) {
      setProblem(toProblem(error));
      throw error;
    }
  }

  const actions: CommentActions = {
    add: (remark) => act(addReviewComment(id, remark)),
    change: (comment, text) => act(changeReviewComment(id, comment, text)),
    remove: (comment) => act(deleteReviewComment(id, comment)).catch(() => {}),
  };

  return (
    <div className="with-panel">
      <div className="half review">
        <main className="scroll">
          <header>
            <h2>{chat.title}</h2>
            {review && (
              <p className="dim">
                <a href={review.url} target="_blank" rel="noreferrer">
                  {texts.name(review.repository, review.number)}
                </a>{" "}
                {texts.by(review.author)}
              </p>
            )}
            <button type="button" className="button show-pane" onClick={() => setTalking(true)}>
              {allTexts.tabs.talk}
            </button>
          </header>
          {review?.files && <Findings {...review} />}
          {review?.files && (
            <Summary review={review} onSave={(summary) => act(changeReviewSummary(id, summary))} />
          )}
          {review && <Content review={review} actions={actions} />}
        </main>
        {review?.files && (
          <Sending
            // What is sent begins anew.
            key={review.sent?.at}
            review={review}
            problem={problem && explain(allTexts, problem)}
            onSend={async (decision) => {
              await act(sendReview(id, decision)).catch(() => {});
              await rest.onChange().catch(() => {});
            }}
          />
        )}
      </div>
      <aside className={talking ? "half panel pane" : "half panel pane tucked"} aria-label={allTexts.tabs.talk}>
        <button type="button" className="plain close-pane" onClick={() => setTalking(false)}>
          {allTexts.project.close}
        </button>
        <Talk
          {...rest}
          chatId={id}
          expertId={null}
          inPane
          problem={talkProblem}
          onProblem={setTalkProblem}
        />
      </aside>
    </div>
  );
}

function Content({ review: { files, comments }, actions }: { review: ReviewView; actions: CommentActions }) {
  const texts = useTexts().review;
  if (!files) return <p className="dim">{texts.loading}</p>;
  const isPlaced = (file: FileChange) => (comment: (typeof comments)[number]) =>
    comment.path === file.path && (file.content === null || hasPlace([file], comment));
  const lost = comments.filter((comment) => !files.some((file) => isPlaced(file)(comment)));
  const lines = files.reduce((sum, { content }) => sum + (content?.split("\n").length ?? 0), 0);
  return (
    <>
      {lost.length > 0 && (
        <section>
          <p className="alert">{texts.lost}</p>
          {lost.map((comment) => (
            <CommentCard
              key={comment.id}
              comment={comment}
              actions={actions}
              place={`${comment.path}:${comment.line}`}
            />
          ))}
        </section>
      )}
      <div className="changed-files">
        {files.map((file) => {
          const own = comments.filter(isPlaced(file));
          return (
            <ReviewFile
              key={file.path}
              file={file}
              comments={own}
              open={lines <= MANY_LINES || own.length > 0}
              actions={actions}
            />
          );
        })}
      </div>
    </>
  );
}

type SummaryProps = { review: ReviewView; onSave: (summary: string) => Promise<void> };

/** What the review says as a whole */
function Summary({ review: { summary }, onSave }: SummaryProps) {
  const texts = useTexts().review;
  const [editing, setEditing] = useState(false);

  return (
    <section className="summary" aria-label={texts.summary}>
      <h3>{texts.summary}</h3>
      {editing ? (
        <Editor
          label={texts.summary}
          initialText={summary}
          allowsNone
          onCancel={() => setEditing(false)}
          onSave={async (text) => {
            await onSave(text);
            setEditing(false);
          }}
        />
      ) : (
        <>
          {summary && <ReplyText text={summary} writing={false} />}
          <button type="button" className="plain" onClick={() => setEditing(true)}>
            {summary ? texts.editSummary : texts.write}
          </button>
        </>
      )}
    </section>
  );
}

type SendingProps = {
  review: ReviewView;
  /** Why something didn't work */
  problem: string | null;
  onSend: (decision: ReviewDecision) => Promise<void>;
};

/** The way to GitHub */
function Sending({ review, problem, onSend }: SendingProps) {
  const texts = useTexts().review;
  const { summary, comments, isOwn, sent } = review;
  const [decision, setDecision] = useState<ReviewDecision>("comment");
  const [sending, setSending] = useState(false);
  const drafts = comments.filter(({ sent }) => !sent).length;
  // An approval needs no words.
  const lacksSummary = decision !== "approve" && !summary.trim();

  async function send() {
    setSending(true);
    await onSend(decision);
    setSending(false);
  }

  return (
    <footer className="sending">
      {sent && (
        <p>
          {texts.sent[sent.decision]}{" "}
          <a href={sent.url} target="_blank" rel="noreferrer">
            {texts.see}
          </a>
        </p>
      )}
      {problem && (
        <p className="notice error" role="alert">
          {problem}
        </p>
      )}
      <div className="choices">
        {!isOwn && (
          <select
            aria-label={texts.decision}
            value={decision}
            onChange={({ target }) => setDecision(target.value as ReviewDecision)}
          >
            {decisions.map((each) => (
              <option key={each} value={each}>
                {texts.decisions[each]}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="main"
          disabled={sending || lacksSummary}
          onClick={() => void send()}
        >
          {texts.send(drafts)}
        </button>
        <small>{lacksSummary ? texts.needsSummary : isOwn ? texts.own : texts.hint}</small>
      </div>
    </footer>
  );
}
