import { useId, useState, type ReactNode } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project, ProjectFile } from "../shared/projects.ts";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { MadeParts } from "./Made.tsx";
import { usePeople, workerOn } from "./people.ts";
import { chatLink } from "./place.ts";
import { describeStep, firstQuestion, madeIn } from "./requests.ts";
import { StateMark } from "./State.tsx";
import { StepList } from "./StepList.tsx";
import { VerifiedCount } from "./VerifiedCount.tsx";

/** How many steps the window shows, from the last one that is done */
const SHOWN_STEPS = 4;

type Props = {
  thread: ChatSummary;
  project?: Project;
  /** Results of the project */
  files?: ProjectFile[];
  /** Whether the thread is open beside the conversation. There is nothing to add then. */
  isOpen: boolean;
};

/** Names the thread that a post belongs to, above it */
export function TopicLink(props: Props) {
  return (
    <ThreadLink {...props} look="topic-link">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 7.5a5.5 4.8 0 1 1 3 4.3l-3 1.2.9-2.6a4.6 4.6 0 0 1-.9-2.9z" />
      </svg>
      <span>{props.thread.title}</span>
    </ThreadLink>
  );
}

/** A thread that has begun with a message, with who is in charge of it */
export function BegunThread(props: Props) {
  const texts = useTexts().project.crew;
  const { title, request } = props.thread;
  const { name, shape } = usePeople()(workerOn(request));
  return (
    <ThreadLink {...props} look="begun">
      <StateMark state={request!.state} />
      <b>{title}</b>
      <VerifiedCount chat={props.thread} />
      <span className="crew" title={texts.lead}>
        <span>
          <Face shape={shape} />
          {name}
        </span>
      </span>
    </ThreadLink>
  );
}

/** Opens a thread. A window beside the link says how it stands, where the browser can show one. */
function ThreadLink({ look, children, ...props }: Props & { look: string; children: ReactNode }) {
  const id = useId();
  const [isShown, setShown] = useState(false);
  const { thread, isOpen } = props;
  return (
    <>
      {/* React doesn't know the attribute yet. */}
      <a className={look} href={chatLink(thread.id)} {...(isOpen ? {} : { interestfor: id })}>
        {children}
      </a>
      {!isOpen && (
        <div id={id} popover="hint" className="peek" onBeforeToggle={({ newState }) => setShown(newState === "open")}>
          {isShown && <Peek {...props} />}
        </div>
      )}
    </>
  );
}

/** What matters about a thread now: its steps while it is at work, else what it needs or has made */
function Peek({ thread, project, files = [] }: Omit<Props, "isOpen">) {
  const allTexts = useTexts();
  const texts = allTexts.project.peek;
  const { title } = thread;
  const { state, steps, pullRequests } = thread.request!;
  if (state === "working" && steps) {
    const from = Math.max(0, steps.done - 1);
    const later = steps.names.length - from - SHOWN_STEPS;
    return (
      <div className="near-steps">
        {from > 0 && <p>{texts.earlier(from)}</p>}
        <StepList steps={steps} state={state} from={from} to={from + SHOWN_STEPS} />
        {later > 0 && <p>{texts.later(later)}</p>}
      </div>
    );
  }
  const review = pullRequests.find(({ state }) => state === "open");
  return (
    <>
      <p>
        <StateMark state={state} /> <b>{title}</b>
      </p>
      <p className="dim small">{describeStep(thread, project, allTexts)}</p>
      {project && <MadeParts project={project.id} files={madeIn(thread, files)} pullRequests={pullRequests} />}
      <p className="acts">
        {review && (
          <a className="button" href={review.url} target="_blank" rel="noreferrer">
            {texts.review}
          </a>
        )}
        <a className="button" href={chatLink(thread.id)}>
          {firstQuestion(thread, allTexts) ? texts.answer : texts.open}
        </a>
      </p>
    </>
  );
}
