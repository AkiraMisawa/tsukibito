import { startsReply, type Message } from "./chat.ts";

/** A Markdown file in which an expert keeps what it knows */
export type Note = {
  /** Relative to the folder of the expert, with / on every system */
  file: string;
  kind: "knowledge" | "skills";
  /** The first heading, or the name of the file */
  title: string;
  /** ISO 8601 */
  updatedAt: string;
};

/** A file of what an expert knows. The title is that of the time when it was read or written */
export type NoteRef = Pick<Note, "file" | "title"> & { expert: string };

/** What a reply has to do with the knowledge of experts */
export type ReplyNotes = {
  /** Which one it is in its conversation, from 1 */
  reply: number;
  /** What was read for it */
  used: NoteRef[];
  /** What the expert has written down or changed */
  learnt: NoteRef[];
  /** Whether the user has taken back what was learnt */
  undone?: boolean;
};

/** Which reply of a conversation */
export type ReplyKey = { chat: string; reply: number };

export function countReplies(messages: Message[]): number {
  return messages.filter(startsReply).length;
}

/** Finds the replies of a thread by the last message of each. The former conversations of it count for themselves. */
export function findReplies(messages: Message[], chatId: string): Map<string, ReplyKey> {
  const counts = new Map<string, number>();
  const replies = new Map<string, ReplyKey>();
  for (const [index, message] of messages.entries()) {
    const chat = message.by?.request ?? chatId;
    const reply = (counts.get(chat) ?? 0) + Number(startsReply(message));
    counts.set(chat, reply);
    const next = messages[index + 1];
    const isLast = !next || startsReply(next) || ["handover", "part"].includes(next.role);
    if (reply > 0 && isLast) replies.set(message.id, { chat, reply });
  }
  return replies;
}
