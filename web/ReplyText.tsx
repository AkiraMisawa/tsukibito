import { createContext, lazy, Suspense, useContext, useMemo, type ComponentProps } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import { CodeBlock } from "./CodeBlock.tsx";
import { useTexts } from "./language.ts";
import { markdownPlugins } from "./markdown.ts";
import { isPageLink } from "./place.ts";
import { PullRequestIcon, useStateBehind } from "./PullRequestIcon.tsx";
import { readTable } from "./table.ts";

const TableGrid = lazy(() => import("./TableGrid.tsx"));

/** Whether the text is still being written */
const WritingContext = createContext(false);

export const replyComponents: Components = {
  a: Link,
  img: ImageLink,
  pre: CodeBlock,
  table: TableView,
};

/** Text of an agent, written in Markdown */
export function ReplyText({ text, writing }: { text: string; writing: boolean }) {
  return (
    <WritingContext value={writing}>
      <Markdown remarkPlugins={markdownPlugins} components={replyComponents}>
        {text}
      </Markdown>
    </WritingContext>
  );
}

/** One to a page of the app opens there, and one to a pull request of an expert shows how that stands. */
function Link({ node: _, children, ...props }: ComponentProps<"a"> & ExtraProps) {
  const texts = useTexts().pullRequest;
  const state = useStateBehind(props.href);
  if (props.href && isPageLink(props.href)) return <a {...props}>{children}</a>;
  // Models can make up a page. An empty window would be worse than no link.
  if (props.href?.startsWith("#")) return <>{children}</>;
  if (!state) return <a {...props} target="_blank" rel="noreferrer">{children}</a>;
  return (
    <a {...props} className="to-pull-request" title={texts[state]} target="_blank" rel="noreferrer">
      <PullRequestIcon state={state} />
      {children}
    </a>
  );
}

/** Tables with numbers become a grid once they are complete. Others wrap long text better as they are. */
function TableView({ node, ...props }: ComponentProps<"table"> & ExtraProps) {
  const writing = useContext(WritingContext);
  const table = useMemo(() => (writing ? null : readTable(node!)), [writing, node]);
  const plain = <PlainTable {...props} />;
  return table ? (
    <Suspense fallback={plain}>
      <TableGrid table={table} />
    </Suspense>
  ) : (
    plain
  );
}

export function PlainTable({ node: _, ...props }: ComponentProps<"table"> & ExtraProps) {
  return (
    <div className="table">
      <table {...props} />
    </div>
  );
}

/** External images don't load by themselves (see imgSrc in server/app.ts). The user may open them. */
export function ImageLink({ src = "", alt }: ComponentProps<"img">) {
  return (
    <a href={src} target="_blank" rel="noreferrer">
      {useTexts().chats.image(alt || src)}
    </a>
  );
}
