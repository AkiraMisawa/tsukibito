import { pictures } from "./copying.ts";

/** What decides how a drawing looks. In a picture, there is no style sheet */
const LOOKS = [
  "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-linecap", "stroke-linejoin",
  "opacity", "display", "visibility", "font-family", "font-size", "font-weight", "text-anchor", "dominant-baseline",
];
/** The light colours of the style sheet. Whoever gets the picture reads it on a light ground */
const ON_LIGHT = "--ex-chart-text:#17191c;--ex-chart-colour-0:#257de0;--ex-chart-colour-1:#00b894";
/** Pixels of the picture for one on the screen, so that it is sharp in print, too */
const SCALE = 2;

/** Makes a picture of each chart in an element as it stands, on a light ground. */
export async function drawPictures(shown: Element): Promise<void> {
  await Promise.all([...shown.querySelectorAll(".ex-chart")].map(drawPicture));
}

async function drawPicture(chart: Element): Promise<void> {
  const drawing = chart.querySelector(".ex-chart-svg");
  if (!drawing) return;
  const { width, height } = drawing.getBoundingClientRect();
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(write(chart, width, height))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  pictures.set(chart, { address: canvas.toDataURL("image/png"), width: Math.round(width), height: Math.round(height) });
}

/** The drawing of a chart as a file of its own */
function write(chart: Element, width: number, height: number): string {
  const copy = chart.cloneNode(true) as HTMLElement;
  // It is gone again before anything is painted.
  copy.style.cssText += `;position:fixed;${ON_LIGHT}`;
  chart.after(copy);
  const drawing = copy.querySelector(".ex-chart-svg")!;
  const styles = [drawing, ...drawing.querySelectorAll("*")].map((element) => {
    const style = getComputedStyle(element);
    return { element, text: LOOKS.map((name) => `${name}:${style.getPropertyValue(name)}`).join(";") };
  });
  for (const { element, text } of styles) element.setAttribute("style", text);
  copy.remove();
  drawing.setAttribute("width", String(width));
  drawing.setAttribute("height", String(height));
  return new XMLSerializer().serializeToString(drawing);
}
