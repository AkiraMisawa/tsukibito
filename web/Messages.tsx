import { memo, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Message } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

const FOLLOW_DISTANCE_PX = 80;

const components: Components = {
  a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  img: ImageLink,
};

/** External images don't load by themselves (see imgSrc in server/app.ts). The user may open them. */
function ImageLink({ src = "", alt }: ComponentProps<"img">) {
  return (
    <a href={src} target="_blank" rel="noreferrer">
      {useTexts().chats.image(alt || src)}
    </a>
  );
}

type Props = {
  messages: Message[];
  /** What is happening, while a reply is in progress */
  activity: string | null;
  /** Stays above the messages */
  heading: ReactNode;
  /** Shows a request to an expert */
  renderRequest: (message: Message) => ReactNode;
};

export function Messages({ messages, activity, heading, renderRequest }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const following = useRef(true);

  // Scrolls with new text only while the end is in view, not while the user reads back.
  function follow() {
    if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }

  useEffect(follow, [messages, activity]);

  // Keeps the end in view when the input grows or the window shrinks.
  useEffect(() => {
    const observer = new ResizeObserver(follow);
    observer.observe(scroller.current!);
    return () => observer.disconnect();
  }, []);

  function onScroll() {
    const { scrollTop, scrollHeight, clientHeight } = scroller.current!;
    following.current = scrollHeight - scrollTop - clientHeight < FOLLOW_DISTANCE_PX;
  }

  return (
    <main ref={scroller} onScroll={onScroll}>
      {heading}
      <div className="messages" aria-live="polite">
        {messages.map((message) =>
          message.role === "request" ? (
            <div key={message.id} className="message">
              {renderRequest(message)}
            </div>
          ) : (
            <MessageView key={message.id} message={message} />
          ),
        )}
        {activity && <p className="activity">{activity}…</p>}
      </div>
    </main>
  );
}

const MessageView = memo(function MessageView({ message }: { message: Message }) {
  if (message.role === "user") {
    return (
      <div className="message user">
        {message.files?.map((name, index) => (
          <span key={index} className="file">
            {name}
          </span>
        ))}
        {message.text}
      </div>
    );
  }
  return (
    <div className="message assistant">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {message.text}
      </Markdown>
    </div>
  );
});
