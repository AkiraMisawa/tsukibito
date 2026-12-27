import { useMemo } from "react";
import Markdown, { type Components } from "react-markdown";
import { markdownPlugins } from "./markdown.ts";
import { replyComponents } from "./ReplyText.tsx";

type Props = {
  text: string;
  /** Where the text is from. Its links start there */
  file: string;
  /** Where the app shows another file */
  linkTo: (file: string) => string;
};

const ROOT = "https://note/";

/** A file in Markdown. Links to other files of the same folder stay in the app. */
export function NoteText({ text, file, linkTo }: Props) {
  const components = useMemo<Components>(
    () => ({
      ...replyComponents,
      a: ({ node: _, href = "", ...props }) => {
        const target = URL.parse(href, ROOT + file);
        return target?.href.startsWith(ROOT) ? (
          <a {...props} href={linkTo(decodeURIComponent(target.pathname.slice(1)))} />
        ) : (
          <a {...props} href={href} target="_blank" rel="noreferrer" />
        );
      },
    }),
    [file],
  );
  return (
    <Markdown remarkPlugins={markdownPlugins} components={components}>
      {text}
    </Markdown>
  );
}
