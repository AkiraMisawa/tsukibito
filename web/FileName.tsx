import type { ReactNode } from "react";
import { useTexts } from "./language.ts";
import { useNamedFile } from "./namedFiles.ts";

type Props = {
  /** As the message names it */
  name: string;
  /** The conversation that the message belongs to, if it isn't the one on the screen */
  chat?: string;
  /** Whether the message is still being written */
  writing?: boolean;
  children?: ReactNode;
};

/** The name of a file in a message. A press opens it if the app can show it. Otherwise it is only a text. */
export function FileName({ name, chat, writing, children = name }: Props) {
  const texts = useTexts().chats;
  const file = useNamedFile(name, chat, writing);
  if (!file) return children;
  const looks = { className: "file-name", title: texts.openFile(name) };
  return file.link === undefined ? (
    <button type="button" {...looks} aria-current={file.isOpen} onClick={file.onOpen}>
      {children}
    </button>
  ) : (
    <a {...looks} href={file.link}>
      {children}
    </a>
  );
}
