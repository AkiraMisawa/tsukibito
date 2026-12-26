import type { MessageOptions } from "@github/copilot-sdk";
import type { UploadedFile } from "../shared/chat.ts";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** 文章はそのままモデルに渡るので、一度に読める長さに収める。 */
const MAX_TEXT_CHARACTERS = 200_000;

/** ファイルの先頭のバイト列で見分ける、そのままモデルに渡せる種類。 */
const BINARY_TYPES = [
  { mimeType: "image/png", matches: (b: Buffer) => b.toString("latin1", 0, 8) === "\x89PNG\r\n\x1a\n" },
  { mimeType: "image/jpeg", matches: (b: Buffer) => b.toString("latin1", 0, 3) === "\xff\xd8\xff" },
  { mimeType: "image/gif", matches: (b: Buffer) => b.toString("latin1", 0, 4) === "GIF8" },
  {
    mimeType: "image/webp",
    matches: (b: Buffer) =>
      b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
  },
  { mimeType: "application/pdf", matches: (b: Buffer) => b.toString("latin1", 0, 5) === "%PDF-" },
];

export type Attachment = NonNullable<MessageOptions["attachments"]>[number];

/** 利用者に見せる、添付できない理由。 */
export class AttachmentError extends Error {}

export function toAttachment({ name, data }: UploadedFile): Attachment {
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_FILE_BYTES) {
    throw new AttachmentError(`${name} は大きすぎます。1つ10MBまでです`);
  }

  const binary = BINARY_TYPES.find(({ matches }) => matches(bytes));
  if (binary) return blob(name, binary.mimeType, bytes);

  const text = decodeText(bytes);
  if (text === null) {
    throw new AttachmentError(`${name} は読めない形式です。画像、PDF、文章のファイルを添付できます`);
  }
  if (text.length > MAX_TEXT_CHARACTERS) {
    throw new AttachmentError(`${name} は長すぎます。文章は20万文字までです`);
  }
  return blob(name, "text/plain", Buffer.from(text));
}

function blob(displayName: string, mimeType: string, bytes: Buffer): Attachment {
  return { type: "blob", displayName, mimeType, data: bytes.toString("base64") };
}

/** Excelが書き出すCSVなどはShift_JISのことがあるので、UTF-8で読めなければ試す。 */
function decodeText(bytes: Buffer): string | null {
  for (const encoding of ["utf-8", "shift_jis"]) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      if (!text.includes("\0")) return text;
    } catch {
      // この文字コードではないので、次を試す。
    }
  }
  return null;
}
