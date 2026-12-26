import { memo, useEffect, useRef } from "react";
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

type Props = { messages: Message[]; waiting: boolean };

export function Messages({ messages, waiting }: Props) {
  const scroller = useRef<HTMLElement>(null);
  const following = useRef(true);

  // 一番下を見ているときだけ、新しい文に合わせて送る。読み返している間は動かさない。
  useEffect(() => {
    if (following.current) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages, waiting]);

  function onScroll() {
    const { scrollTop, scrollHeight, clientHeight } = scroller.current!;
    following.current = scrollHeight - scrollTop - clientHeight < FOLLOW_DISTANCE_PX;
  }

  return (
    <main ref={scroller} onScroll={onScroll}>
      <div className="messages" aria-live="polite">
        {messages.length === 0 && !waiting && <p className="empty">今日は何から片付けますか?</p>}
        {messages.map((message) => (
          <MessageView key={message.id} message={message} />
        ))}
        {waiting && <p className="waiting">作業中…</p>}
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
