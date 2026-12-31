import { strFromU8, unzipSync } from "fflate";

/** The parts of a file of Office by their paths. Those in XML as text */
export function openOffice(bytes: Uint8Array): { parts: Record<string, Uint8Array>; xml: (path: string) => string } {
  const parts = unzipSync(bytes);
  return { parts, xml: (path) => strFromU8(parts[path]!) };
}

/** What each paragraph of a text in Word says, after the id of its style. In a table, each cell is one */
export function paragraphsIn(document: string): string[] {
  return [...document.matchAll(/<w:p>.*?<\/w:p>/gs)].map(([paragraph]) => {
    const style = /<w:pStyle w:val="([^"]+)"/.exec(paragraph)?.[1];
    const text = [...paragraph.matchAll(/<w:t [^>]*>([^<]*)|<w:br\/>/g)].map(([, text]) => text ?? "\n").join("");
    const read = text.replace(/&(\w+);/g, (_, name: string) => ESCAPED[name]!);
    return style ? `${style}: ${read}` : read;
  });
}

const ESCAPED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };
