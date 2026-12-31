import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { addressesOn } from "../shared/slidePlaces.ts";
import { readSlides } from "../shared/slides.ts";
import type { FigurePlace } from "./api.ts";
import { AppearanceContext } from "./appearance.ts";
import type { Seen } from "./diagramPicture.tsx";
import { LanguageContext } from "./language.ts";
import { readSlideFigures } from "./slideFigures.ts";
import { SlideSheet } from "./SlideSheet.tsx";

/** Puts each slide on a page of its own, where only a printer sees it, until `print` has ended. */
async function putOnPaper<Result>(text: string, place: FigurePlace, seen: Seen, print: () => Promise<Result>): Promise<Result> {
  const { slides } = readSlides(text);
  const figures = await readSlideFigures(addressesOn(slides), place, seen);
  const pages = document.createElement("div");
  pages.className = "pages";
  document.body.append(pages);
  const root = createRoot(pages);
  try {
    flushSync(() =>
      root.render(
        <LanguageContext value={seen.language}>
          <AppearanceContext value={seen.appearance}>
            {slides.map((slide, index) => (
              <SlideSheet key={index} slide={slide} number={index + 1} figures={figures} />
            ))}
          </AppearanceContext>
        </LanguageContext>,
      ),
    );
    // The browser asks for the letters that it has yet to draw once it knows where they stand.
    pages.getBoundingClientRect();
    await document.fonts.ready;
    return await print();
  } finally {
    root.unmount();
    pages.remove();
  }
}

/** Opens the window of the browser for printing, which also saves a PDF. Ends when the user has closed it */
export const printSlides = (text: string, place: FigurePlace, seen: Seen) =>
  putOnPaper(text, place, seen, async () => {
    const { title } = document;
    // The browser names the PDF after the page.
    document.title = place.file.split("/").at(-1)!.replace(/\.[^.]+$/, "");
    const printed = new Promise((resolve) => addEventListener("afterprint", resolve, { once: true }));
    window.print();
    await printed;
    document.title = title;
  });

/** Only the desktop app can make a PDF by itself. */
export const toPdf = (text: string, place: FigurePlace, seen: Seen) =>
  putOnPaper(text, place, seen, async () => new Blob([await window.desktop!.toPdf()], { type: "application/pdf" }));
