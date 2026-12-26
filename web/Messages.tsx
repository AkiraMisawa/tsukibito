import { memo, useEffect, useRef, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Message } from "../shared/chat.ts";

const FOLLOW_DISTANCE_PX = 80;

const components: Components = {
  a: ({ node: _, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  // 外部の画像は自動で読み込まず(server/app.tsのimgSrc)、開くかどうかを利用者に任せる。
  img: ({ src, alt }) => (
    <a href={src} target="_blank" rel="noreferrer">
      画像: {alt || src}
    </a>
  ),
};

type Props = {
  messages: Message[];
  /** 返答の途中なら、今していること */
  activity: string | null;
  /** 会話の上に出し続けるもの */
  heading: ReactNode;
  /** 専門家への依頼の見せ方 */
  renderRequest: (message: Message) => ReactNode;
};

export function Messages({ messages, activity, heading, renderRequest }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const following = useRef(true);

  // 一番下を見ているときだけ、新しい文に合わせて送る。読み返している間は動かさない。
  function follow() {
    if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }

  useEffect(follow, [messages, activity]);

  // 入力欄が伸びたり、窓が縮んだりして見える範囲が狭くなっても、一番下を見せ続ける。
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
