import type { Looks } from "../shared/diagram.ts";
import { locales, type Language } from "../shared/locales/index.ts";
import { nameOf } from "../shared/projects.ts";
import { addressesOn } from "../shared/slidePlaces.ts";
import { readSlides } from "../shared/slides.ts";
import type { FigurePlace } from "./api.ts";
import { writeDeck } from "./office/deck.ts";
import { readDeckTemplate } from "./office/deckTemplate.ts";
import { plainDeck } from "./office/slideParts.ts";
import { sourceOf } from "./reportFigures.ts";
import { readSlideFigures } from "./slideFigures.ts";
import { openTemplate } from "./templates.ts";

const TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** Slides as a file of PowerPoint */
export async function toPowerPoint(text: string, place: FigurePlace, seen: { language: Language; looks: Looks }): Promise<Blob> {
  const { language } = seen;
  const { slides } = readSlides(text);
  const bytes = writeDeck({
    frame: (await openTemplate("powerpoint", readDeckTemplate)) ?? plainDeck(),
    slides,
    figures: await readSlideFigures(addressesOn(slides), place, seen),
    sourceOf: ({ file, updatedAt }) => sourceOf(file, updatedAt, language),
    missing: ({ alt, url }, reason) => locales[language].figure.failed(alt || nameOf(url), reason),
  });
  return new Blob([bytes], { type: TYPE });
}
