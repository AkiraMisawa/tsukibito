// Reads the PDF at the given path. It is a process of its own, because a file from anywhere can take
// forever or crash what reads it, which leaves the app alone.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { getDocument, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/** `most` is after how many characters to stop, once a page is complete */
export type PdfOrder = { from: number; most: number } | { picture: number };
export type PdfAnswer = { problem: string } | { pages: number; texts?: string[]; picture?: Uint8Array };

/** Pixels of the longer side of a picture. Models make larger ones smaller */
const PICTURE_SIZE = 1500;

/** What the library draws with in Node.js. Its own types leave that open */
type CanvasFactory = {
  create(width: number, height: number): { canvas: HTMLCanvasElement & { toBuffer(type: "image/png"): Buffer } };
};

/** Of what the library needs for fonts and pictures that aren't complete in the file */
const own = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
// The library insists on this slash, also on Windows.
const folder = (name: string) => `${join(own, name)}/`;

async function read(path: string, order: PdfOrder): Promise<PdfAnswer> {
  const pdf = await getDocument({
    data: new Uint8Array(await readFile(path)),
    cMapUrl: folder("cmaps"),
    standardFontDataUrl: folder("standard_fonts"),
    wasmUrl: folder("wasm"),
    verbosity: 0,
  }).promise;
  const pages = pdf.numPages;
  const first = "picture" in order ? order.picture : order.from;
  if (first > pages) return { problem: `There are only ${pages} pages` };

  if ("picture" in order) {
    const page = await pdf.getPage(first);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: PICTURE_SIZE / Math.max(width, height) });
    const { canvas } = (pdf.canvasFactory as CanvasFactory).create(viewport.width, viewport.height);
    await page.render({ canvas, viewport }).promise;
    return { pages, picture: canvas.toBuffer("image/png") };
  }

  const texts: string[] = [];
  for (let length = 0, number = first; number <= pages && length < order.most; number++) {
    const text = await textOf(await pdf.getPage(number));
    texts.push(text);
    length += text.length;
  }
  return { pages, texts };
}

async function textOf(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent();
  return items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("").trim();
}

process.on("message", async (order: PdfOrder) => {
  const answer = await read(process.argv[2]!, order).catch((error: Error) => ({ problem: error.message }));
  process.send!(answer, () => process.exit());
});
process.on("disconnect", () => process.exit());
