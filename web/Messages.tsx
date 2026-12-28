import { Fragment, lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Message, RequestResult } from "../shared/chat.ts";
import type { SavedFile } from "../shared/projects.ts";
import { ChangeLine } from "./ChangeView.tsx";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { usePeople, type Person } from "./people.ts";
import { ReplyText } from "./ReplyText.tsx";

const GraphView = lazy(() => import("./GraphView.tsx"));

const FOLLOW_DISTANCE_PX = 80;
/** Room above the start of a long question */
const QUESTION_MARGIN_PX = 16;

type Props = {
  /** Whether it stands beside another conversation, which is what the page is about */
  inPane: boolean;
  messages: Message[];
  /** Who replies */
  person: Person;
  running: boolean;
  /** What is happening, while a reply is in progress */
  activity: string | null;
  /** Who wrote the first message, if not the user. For work that started by itself, what started it */
  opening: "manager" | { event: string } | null;
  /** Shows a request to an expert */
  renderRequest: (message: Message) => ReactNode;
  /** Shows what an expert has answered */
  renderResult: (result: RequestResult) => ReactNode;
  /** Shows a result where it was saved */
  renderFile: (saved: SavedFile) => ReactNode;
  /** What goes to the model later: messages, and results that are on the screen already */
  queue: Message[];
  /** Why the messages wait */
  queueNote: string;
  onTakeBack: (message: Message) => void;
  /** Changes when the user sends a message */
  sent: number;
  /** How many questions to the user there are */
  questions: number;
  /** The questions, which come last */
  children: ReactNode;
};

export function Messages(props: Props) {
  const { inPane, person, running, activity, opening, questions, children } = props;
  const { renderRequest, renderResult, renderFile, queue, queueNote, onTakeBack, sent } = props;
  const messages = props.messages.filter((_, index, all) => !isSavedAgain(all, index));
  const people = usePeople();
  const texts = useTexts().chats;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);

  // Scrolls with new text only while the end is in view, not while the user reads back.
  function follow() {
    // The user may have scrolled just now. The browser reports it later.
    noticeScroll();
    if (following.current) scrollToEnd();
  }

  function scrollToEnd() {
    const element = scroller.current!;
    element.scrollTo({ top: element.scrollHeight });
    lastTop.current = element.scrollTop;
  }

  useEffect(follow, [props.messages, queue, activity]);

  // Whoever sends a message wants to see the reply.
  useLayoutEffect(() => {
    following.current = true;
    scrollToEnd();
  }, [sent]);

  // The user reads a long question from its start, and scrolls to the buttons at its end.
  useLayoutEffect(() => {
    const question = content.current!.querySelector(".approval");
    if (!question || !following.current) return;
    scrollToEnd();
    const element = scroller.current!;
    const start = question.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (start >= QUESTION_MARGIN_PX) return;
    element.scrollBy({ top: start - QUESTION_MARGIN_PX });
    lastTop.current = element.scrollTop;
    following.current = false;
  }, [questions]);

  // Keeps the end in view when a graph appears, the input grows or the window shrinks.
  // It ends with the elements. A later end would still report that they are gone.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(follow);
    observer.observe(scroller.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);

  function noticeScroll() {
    const { scrollTop, scrollHeight, clientHeight } = scroller.current!;
    const distance = scrollHeight - scrollTop - clientHeight;
    if (scrollTop < lastTop.current) {
      // Even a little way up means reading back, as a scroll begins small. When the content gets
      // shorter the view moves up by itself, but stays at the end.
      following.current = distance <= 1;
    } else if (scrollTop > lastTop.current && distance < FOLLOW_DISTANCE_PX) {
      following.current = true;
    }
    lastTop.current = scrollTop;
  }

  const renderMessage = (message: Message, index: number) => {
    const { id, role, results } = message;
    if (results) {
      return (
        <Fragment key={id}>
          {results.map((result) => (
            <Fragment key={result.id}>{renderResult(result)}</Fragment>
          ))}
          {role === "user" && <OwnMessage message={message} />}
        </Fragment>
      );
    }
    if (message.role === "user") {
      if (index > 0 || !opening) return <OwnMessage key={message.id} message={message} />;
      if (opening === "manager") {
        return (
          <Line key={message.id} person={people()}>
            <p className="order">{message.text}</p>
          </Line>
        );
      }
      return (
        <details key={message.id} className="event">
          <summary>
            <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true">
              <path d="M7.2.8L2.2 7h3l-.6 4.2L9.8 5H6.7z" />
            </svg>
            {opening.event}
          </summary>
          <p className="order">{message.text}</p>
        </details>
      );
    }
    if (message.role === "resume") {
      return (
        <p key={message.id} className="event">
          {texts.resumed}
        </p>
      );
    }
    return (
      <Line key={message.id} person={person} goesOn={speaks(messages[index - 1])}>
        {message.role === "request" ? (
          renderRequest(message)
        ) : message.saved ? (
          renderFile(message.saved)
        ) : (
          <Reply message={message} writing={running && index === messages.length - 1} />
        )}
      </Line>
    );
  };

  const unsent = queue.filter(({ results }) => !results);
  const Frame = inPane ? "div" : "main";
  return (
    <Frame ref={scroller} className="messages" onScroll={noticeScroll}>
      <div className="column" aria-live="polite" ref={content}>
        {messages.map(renderMessage)}
        {activity && (
          <div className="line activity">
            <Face shape={person.shape} state="working" />
            <p className="dim">{activity}…</p>
          </div>
        )}
        {queue.filter(({ results }) => results).map(renderMessage)}
        {children}
        {unsent.map((message) => (
          <div key={message.id} className="unsent">
            {renderMessage(message, messages.length)}
            <p className="dim small">
              {queueNote}{" "}
              <button type="button" className="plain" onClick={() => onTakeBack(message)}>
                {texts.takeBack}
              </button>
            </p>
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** Whether the same result is saved once more in the same reply. Only the last one counts then */
function isSavedAgain(messages: Message[], index: number): boolean {
  const file = messages[index]!.saved?.file;
  if (file === undefined) return false;
  const next = messages.findIndex(({ role }, at) => at > index && ["user", "report"].includes(role));
  const rest = messages.slice(index + 1, next === -1 ? undefined : next);
  return rest.some(({ saved }) => saved?.file === file);
}

/** Whether a message shows the face of who replies, so that the next one can go on without it */
export function speaks(message: Message | undefined): boolean {
  return message !== undefined && !["user", "report", "resume"].includes(message.role);
}

type LineProps = {
  person: Person;
  /** Whether the same person has just spoken. The face and the name are then left out */
  goesOn?: boolean;
  children: ReactNode;
};

/** What someone other than the user says */
export function Line({ person: { name, shape }, goesOn = false, children }: LineProps) {
  return (
    <div className="line">
      {goesOn ? <span /> : <Face shape={shape} />}
      <div>
        {!goesOn && <p className="name">{name}</p>}
        {children}
      </div>
    </div>
  );
}

function OwnMessage({ message: { files, text } }: { message: Message }) {
  return (
    <div className="message user">
      {files?.map((name, index) => (
        <span key={index} className="file">
          {name}
        </span>
      ))}
      {text}
    </div>
  );
}

type ReplyProps = { message: Message; writing: boolean };

const Reply = memo(function Reply({ message: { text, graph, change }, writing }: ReplyProps) {
  if (change) return <ChangeLine title={text} change={change} />;
  if (graph) {
    return (
      <Suspense fallback={<p className="dim">{text}</p>}>
        <GraphView title={text} graph={graph} />
      </Suspense>
    );
  }
  return (
    <div className="message assistant">
      <ReplyText text={text} writing={writing} />
    </div>
  );
});
