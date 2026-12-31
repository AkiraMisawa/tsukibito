import { pictures } from "./copying.ts";

/** What decides how a drawing looks. In a picture, there is no style sheet */
const LOOKS = [
  "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  "opacity", "display", "visibility", "font-family", "font-size", "font-weight", "text-anchor", "dominant-baseline", "rx",
];
/** The light colours of the style sheet. Whoever gets the picture reads it on a light ground */
const ON_LIGHT = "color-scheme:light;--ex-chart-text:#17191c;--ex-chart-colour-0:#257de0;--ex-chart-colour-1:#00b894";
/** Pixels of the picture for one on the screen, so that it is sharp in print, too */
export const SCALE = 2;
/** Around the title of a diagram, and its size */
const TITLE = { edge: 8, size: 16 };
const ANCHORS: Record<string, CanvasTextAlign> = { start: "left", middle: "center", end: "right" };

/** Makes a picture of each chart and diagram in an element as it stands, on a light ground. */
export async function drawPictures(shown: Element): Promise<void> {
  await Promise.all([
    ...[...shown.querySelectorAll(".ex-chart")].map(drawChart),
    ...[...shown.querySelectorAll<HTMLElement>(".diagram")].map(async (diagram) => keep(diagram, await drawDiagram(diagram))),
  ]);
}

async function drawChart(chart: Element): Promise<void> {
  const drawing = chart.querySelector<SVGSVGElement>(".ex-chart-svg");
  if (!drawing) return;
  // Not what it takes on the screen: slides are shown smaller than they are.
  const [width, height] = [drawing.width, drawing.height].map(({ baseVal }) => baseVal.value) as [number, number];
  const { canvas, pen } = begin(width, height);
  pen.drawImage(await toImage(takeOut(chart, ".ex-chart-svg"), width, height), 0, 0, width, height);
  keep(chart, canvas);
}

/** The whole diagram, also what the user has to scroll to, with its title if that stands nowhere else */
export async function drawDiagram(diagram: HTMLElement): Promise<HTMLCanvasElement> {
  const drawing = takeOut(diagram, "svg");
  const { x, y, width, height } = drawing.viewBox.baseVal;
  // A picture within a page has none of its fonts, and others would be wider. So the texts are written here.
  const texts = [...drawing.querySelectorAll("text")];
  for (const text of texts) text.remove();
  const image = await toImage(drawing, width, height);

  const { title } = diagram.dataset;
  const { edge, size } = TITLE;
  const font = `600 ${size}px ${getComputedStyle(diagram).fontFamily}`;
  const ruler = document.createElement("canvas").getContext("2d")!;
  ruler.font = font;
  const head = title ? size + 2 * edge : 0;
  const titled = title ? Math.ceil(ruler.measureText(title).width) + 2 * edge : 0;
  const { canvas, pen } = begin(Math.max(width, titled), head + height);
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(image, 0, head, width, height);
  if (title) {
    pen.font = font;
    pen.fillStyle = "#17191c";
    pen.fillText(title, -x, edge + size * 0.85);
  }
  pen.translate(-x, head - y);
  for (const text of texts) {
    const { style } = text;
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    pen.fillStyle = style.fill;
    pen.textAlign = ANCHORS[style.textAnchor]!;
    pen.fillText(text.textContent, Number(text.getAttribute("x")), Number(text.getAttribute("y")));
  }
  return canvas;
}

export const toPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!), "image/png"));

function begin(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const pen = canvas.getContext("2d")!;
  pen.scale(SCALE, SCALE);
  return { canvas, pen };
}

function keep(shown: Element, canvas: HTMLCanvasElement): void {
  const [width, height] = [Math.round(canvas.width / SCALE), Math.round(canvas.height / SCALE)];
  pictures.set(shown, { address: canvas.toDataURL("image/png"), width, height });
}

/** A copy of the drawing in an element, with its looks on a light ground written into it */
function takeOut(shown: Element, selector: string): SVGSVGElement {
  const copy = shown.cloneNode(true) as HTMLElement;
  // It is gone again before anything is painted.
  copy.style.cssText += `;position:fixed;${ON_LIGHT}`;
  // What the user points at is nobody else's business.
  for (const pointed of copy.querySelectorAll("[data-pointed]")) pointed.removeAttribute("data-pointed");
  shown.after(copy);
  const drawing = copy.querySelector<SVGSVGElement>(selector)!;
  const styles = [drawing, ...drawing.querySelectorAll("*")].map((element) => {
    const style = getComputedStyle(element);
    return { element, text: LOOKS.map((name) => `${name}:${style.getPropertyValue(name)}`).join(";") };
  });
  for (const { element, text } of styles) element.setAttribute("style", text);
  copy.remove();
  return drawing;
}

async function toImage(drawing: SVGSVGElement, width: number, height: number): Promise<HTMLImageElement> {
  drawing.setAttribute("width", String(width));
  drawing.setAttribute("height", String(height));
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(drawing))}`;
  await image.decode();
  return image;
}
