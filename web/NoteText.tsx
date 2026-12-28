import { useMemo, type ReactNode } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import { markdownPlugins } from "./markdown.ts";
import { showMarks } from "./difference.ts";
import { PASSAGE, separatePassages, type Passage } from "./passages.ts";
import { PlainTable, replyComponents } from "./ReplyText.tsx";

type Props = {
  text: string;
  /** Where the text is from. Its links start there */
  file: string;
  /** Where the app shows another file */
  linkTo: (file: string) => string;
  /** Whether it has marks that show what differs from another version */
  marked?: boolean;
  /** Shows a paragraph, a list or a table together with what the user can do with it. Has to stay the same */
  around?: (passage: Passage, content: ReactNode) => ReactNode;
};

const ROOT = "https://note/";

/** A file in Markdown. Links to other files of the same folder stay in the app. */
export function NoteText({ text, file, linkTo, marked = false, around }: Props) {
  const components = useMemo<Components>(
    () => ({
      ...replyComponents,
      // A grid and code in colours would lose the marks.
      ...(marked && { table: PlainTable, pre: "pre" }),
      ...(around && {
        [PASSAGE]: ({ node, children }: ExtraProps & { children?: ReactNode }) =>
          around({ start: node!.position!.start.offset!, end: node!.position!.end.offset! }, children),
      }),
      a: ({ node: _, href = "", ...props }) => {
        const target = URL.parse(href, ROOT + file);
        return target?.href.startsWith(ROOT) ? (
          <a {...props} href={linkTo(decodeURIComponent(target.pathname.slice(1)))} />
        ) : (
          <a {...props} href={href} target="_blank" rel="noreferrer" />
        );
      },
    }),
    [file, marked, around],
  );
  return (
    <Markdown
      remarkPlugins={markdownPlugins}
      rehypePlugins={[...(marked ? [showMarks] : []), ...(around ? [separatePassages] : [])]}
      components={components}
    >
      {text}
    </Markdown>
  );
}
