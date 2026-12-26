import type { UploadedFile } from "../shared/chat.ts";
import { UserError } from "./errors.ts";
import { decodeText } from "./files.ts";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Text goes to the model as it is, so it has to fit into the context. */
const MAX_TEXT_CHARACTERS = 200_000;

/** Formats that models can read directly, recognized by their first bytes */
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

export type Attachment = {
  name: string;
  mimeType: string;
  /** Base64 */
  data: string;
};

export function toAttachment({ name, data }: UploadedFile): Attachment {
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_FILE_BYTES) throw new UserError("attachment-too-large", name);

  const binary = BINARY_TYPES.find(({ matches }) => matches(bytes));
  if (binary) return { name, mimeType: binary.mimeType, data };

  const text = decodeText(bytes);
  if (text === null) throw new UserError("attachment-unreadable", name);
  if (text.length > MAX_TEXT_CHARACTERS) throw new UserError("attachment-too-long", name);
  return { name, mimeType: "text/plain", data: Buffer.from(text).toString("base64") };
}
