import {
  createContext,
  lazy,
  memo,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import type { Message } from "../shared/chat.ts";
import { useTexts } from "./language.ts";
import { markdownPlugins } from "./markdown.ts";
import { readTable } from "./table.ts";

const GraphView = lazy(() => import("./GraphView.tsx"));
const TableGrid = lazy(() => import("./TableGrid.tsx"));

const FOLLOW_DISTANCE_PX = 80;

const components: Components = {
  a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  img: ImageLink,
  table: TableView,
};

/** Whether the reply is still being written */
const WritingContext = createContext(false);

/** Tables with numbers become a grid once they are complete. Others wrap long text better as they are. */
function TableView({ node, ...props }: ComponentProps<"table"> & ExtraProps) {
  const writing = useContext(WritingContext);
  const table = useMemo(() => (writing ? null : readTable(node!)), [writing, node]);
  const plain = <table {...props} />;
  return table ? (
    <Suspense fallback={plain}>
      <TableGrid table={table} />
    </Suspense>
  ) : (
    plain
  );
}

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
  running: boolean;
  /** What is happening, while a reply is in progress */
  activity: string | null;
  /** Stays above the messages */
  heading: ReactNode;
  /** Shows a request to an expert */
  renderRequest: (message: Message) => ReactNode;
};

export function Messages({ messages, running, activity, heading, renderRequest }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const last = messages.at(-1);
  const unanswered = last?.role === "user" ? last.id : null;

  // Scrolls with new text only while the end is in view, not while the user reads back.
  function follow() {
    if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }

  useEffect(follow, [messages, activity]);

  // Whoever sends a message wants to see the reply.
  useEffect(() => {
    if (!unanswered) return;
    following.current = true;
    follow();
  }, [unanswered]);

  // Keeps the end in view when a graph appears, the input grows or the window shrinks.
  useEffect(() => {
    const observer = new ResizeObserver(follow);
    observer.observe(scroller.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);

  function onScroll() {
    const { scrollTop, scrollHeight, clientHeight } = scroller.current!;
    const atEnd = scrollHeight - scrollTop - clientHeight < FOLLOW_DISTANCE_PX;
    // The content may have grown since `follow` scrolled, so only moving up means reading back.
    if (atEnd || scrollTop < lastTop.current) following.current = atEnd;
    lastTop.current = scrollTop;
  }

  return (
    <main ref={scroller} onScroll={onScroll}>
      {heading}
      <div className="messages" aria-live="polite" ref={content}>
        {messages.map((message, index) =>
          message.role === "request" ? (
            <div key={message.id} className="message">
              {renderRequest(message)}
            </div>
          ) : (
            <MessageView
              key={message.id}
              message={message}
              writing={running && index === messages.length - 1}
            />
          ),
        )}
        {activity && <p className="activity">{activity}…</p>}
      </div>
    </main>
  );
}

type MessageProps = { message: Message; writing: boolean };

const MessageView = memo(function MessageView({ message, writing }: MessageProps) {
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
  if (message.graph) {
    return (
      <Suspense fallback={<p className="activity">{message.text}</p>}>
        <GraphView title={message.text} graph={message.graph} />
      </Suspense>
    );
  }
  return (
    <div className="message assistant">
      <WritingContext value={writing}>
        <Markdown remarkPlugins={markdownPlugins} components={components}>
          {message.text}
        </Markdown>
      </WritingContext>
    </div>
  );
});
