import { strFromU8, unzipSync } from "fflate";

/** The parts of a file of Office by their paths. Those in XML as text */
export function openOffice(bytes: Uint8Array): { parts: Record<string, Uint8Array>; xml: (path: string) => string } {
  const parts = unzipSync(bytes);
  return { parts, xml: (path) => strFromU8(parts[path]!) };
}

/** The pages of a PDF, each with its size in points */
export const pagesIn = (pdf: Uint8Array): string[] =>
  [...Buffer.from(pdf).toString("latin1").matchAll(/\/Type \/Page\n[^]*?\/MediaBox \[([^\]]*)\]/g)].map(([, size]) => size!);

/** What each paragraph of a text in Word says, after the id of its style. In a table, each cell is one */
export function paragraphsIn(document: string): string[] {
  return [...document.matchAll(/<w:p>.*?<\/w:p>/gs)].map(([paragraph]) => {
    const style = /<w:pStyle w:val="([^"]+)"/.exec(paragraph)?.[1];
    const text = [...paragraph.matchAll(/<w:t [^>]*>([^<]*)|<w:br\/>/g)].map(([, text]) => text ?? "\n").join("");
    const read = unescape(text);
    return style ? `${style}: ${read}` : read;
  });
}

const ESCAPED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };

/** What stands on a slide of PowerPoint or in its notes: the place in the layout, or the name, and what it says */
export function shapesIn(slide: string): { name: string; place?: string; says: string[]; box?: number[] }[] {
  return [...slide.matchAll(/<p:(sp|graphicFrame|grpSpPr)>.*?<\/p:\1>/gs)].flatMap(([shape, kind]) => {
    if (kind === "grpSpPr") return [];
    const place = /<p:ph ([^>]*)\/>/.exec(shape)?.[1];
    const box = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(shape)?.slice(1).map((length) => Math.round(Number(length) / 12_700));
    const says = [...shape.matchAll(/<a:p(?: [^>]*)?>.*?<\/a:p>/gs)].map(([paragraph]) =>
      unescape([...paragraph.matchAll(/<a:t>([^<]*)|<a:br\/>/g)].map(([, text]) => text ?? "\n").join("")),
    );
    return [{ name: unescape(/ name="([^"]*)"/.exec(shape)![1]!), ...(place && { place }), says, ...(box && { box }) }];
  });
}

const unescape = (text: string) => text.replace(/&(\w+);/g, (_, name: string) => ESCAPED[name]!);
