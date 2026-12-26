import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Message } from "../shared/chat.ts";
import { ChangeLine } from "./ChangeView.tsx";
import { Face } from "./Face.tsx";
import { usePeople, type Person } from "./people.ts";
import { ReplyText } from "./ReplyText.tsx";

const GraphView = lazy(() => import("./GraphView.tsx"));

const FOLLOW_DISTANCE_PX = 80;
/** Room above the start of a long question */
const QUESTION_MARGIN_PX = 16;

type Props = {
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
  /** How many questions to the user there are */
  questions: number;
  /** The questions, which come last */
  children: ReactNode;
};

export function Messages(props: Props) {
  const { messages, person, running, activity, opening, renderRequest, questions, children } = props;
  const people = usePeople();
  const scroller = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const lastSent = messages.findLast(({ role }) => role === "user")?.id;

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

  useEffect(follow, [messages, activity]);

  // Whoever sends a message wants to see the reply.
  useLayoutEffect(() => {
    following.current = true;
    scrollToEnd();
  }, [lastSent]);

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
  useEffect(() => {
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
    return (
      <Line key={message.id} person={person} goesOn={(messages[index - 1]?.role ?? "user") !== "user"}>
        {message.role === "request" ? (
          renderRequest(message)
        ) : (
          <Reply message={message} writing={running && index === messages.length - 1} />
        )}
      </Line>
    );
  };

  return (
    <main ref={scroller} onScroll={noticeScroll}>
      <div className="column" aria-live="polite" ref={content}>
        {messages.map(renderMessage)}
        {activity && (
          <div className="line activity">
            <Face shape={person.shape} state="working" />
            <p className="dim">{activity}…</p>
          </div>
        )}
        {children}
      </div>
    </main>
  );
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
