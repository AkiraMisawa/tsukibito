import { createContext, lazy, Suspense, useContext, useMemo, type ComponentProps } from "react";
import Markdown, { defaultUrlTransform, type Components, type ExtraProps } from "react-markdown";
import { decode } from "../shared/figures.ts";
import { isAtLine, isWebAddress } from "../shared/namedFiles.ts";
import { CodeBlock } from "./CodeBlock.tsx";
import { FileName } from "./FileName.tsx";
import { useTexts } from "./language.ts";
import { markdownPlugins } from "../shared/markdown.ts";
import { isPageLink } from "./place.ts";
import { PullRequestIcon, useStateBehind } from "./PullRequestIcon.tsx";
import { readTable } from "./table.ts";

const TableGrid = lazy(() => import("./TableGrid.tsx"));

type Source = {
  /** Whether the text is still being written */
  writing: boolean;
  /** The conversation that it belongs to, if it isn't the one on the screen */
  chat?: string;
};

const SourceContext = createContext<Source>({ writing: false });

export const replyComponents: Components = {
  a: ReplyLink,
  code: InlineCode,
  img: ImageLink,
  pre: CodeBlock,
  table: TableView,
};

/** Text of an agent, written in Markdown */
export function ReplyText({ text, writing, chat }: { text: string } & Source) {
  const source = useMemo(() => ({ writing, chat }), [writing, chat]);
  return (
    <SourceContext value={source}>
      <Markdown remarkPlugins={markdownPlugins} components={replyComponents} urlTransform={keepPaths}>
        {text}
      </Markdown>
    </SourceContext>
  );
}

/** The usual one drops what begins with C:, file: or price.py:, as if it could run something. */
const keepPaths = (address: string) =>
  /^(?:file|[a-z]):/i.test(address) || isAtLine(address) ? address : defaultUrlTransform(address);

/** Models write the names of files like code, too. */
function InlineCode({ node: _, children, ...props }: ComponentProps<"code"> & ExtraProps) {
  const code = <code {...props}>{children}</code>;
  const source = useContext(SourceContext);
  return typeof children === "string" ? <FileName name={children} {...source}>{code}</FileName> : code;
}

function ReplyLink({ href = "", ...props }: ComponentProps<"a"> & ExtraProps) {
  const source = useContext(SourceContext);
  if (isPageLink(href)) return <a href={href}>{props.children}</a>;
  // Models can make up a page. An empty window would be worse than no link.
  if (href.startsWith("#")) return <>{props.children}</>;
  if (isWebAddress(href)) return <OuterLink {...props} href={href} />;
  // Without the app, a path leads nowhere.
  return <FileName name={decode(href)} {...source}>{props.children}</FileName>;
}

/** One to a pull request of an expert shows how that stands. */
function OuterLink({ node: _, children, ...props }: ComponentProps<"a"> & ExtraProps) {
  const texts = useTexts().pullRequest;
  const state = useStateBehind(props.href);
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
  const { writing } = useContext(SourceContext);
  const read = useMemo(() => (writing ? null : readTable(node!)), [writing, node]);
  // The node is a new one each time the text is drawn. The grid forgets its order and what is selected
  // when it gets another table, so it keeps the one it has as long as that says the same.
  const table = useMemo(() => read, [JSON.stringify(read)]);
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
