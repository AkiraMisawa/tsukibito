import { brotliDecompressSync, gunzipSync, inflateSync, zstdDecompressSync } from "node:zlib";

const READERS: Record<string, (bytes: Uint8Array) => Buffer> = {
  gzip: gunzipSync,
  deflate: inflateSync,
  br: brotliDecompressSync,
  zstd: zstdDecompressSync,
};

/**
 * The text of a request, also if it is compressed. Throws for anything else, because what the app
 * can't read must not leave the computer.
 */
export function readBody(bytes: Uint8Array, encoding: string | null | undefined): string {
  if (!encoding || encoding === "identity") return Buffer.from(bytes).toString();
  const read = READERS[encoding.toLowerCase()];
  if (!read) throw new Error(`The app can't look for secrets in a request that is compressed with ${encoding}`);
  return read(bytes).toString();
}
