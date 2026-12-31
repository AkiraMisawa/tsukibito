// Fills a template of PowerPoint with slides, such as that of a company.
import { LINE, type Box } from "../../shared/slidePlaces.ts";
import { SLIDE } from "../../shared/slides.ts";
import { DRAWING, toPoints } from "./drawing.ts";
import { OfficeFile } from "./file.ts";
import { addNotesMaster, COLOURED, LEVELS, MAIN_TYPE, NAMES, notesMasters, PRESENTATION, RELATIONS, type DeckFrame, type SlideLayout, type TextRoom } from "./slideParts.ts";
import { THEME_TYPE } from "./theme.ts";
import { graft, toXml } from "./xml.ts";

/** What the file says about itself, which isn't true for new slides, and who has commented on the old ones */
const ABOUT = ["core-properties", "extended-properties", "thumbnail", "viewProps", "commentAuthors", "authors"];
/** What refers to the old slides, and the lock of the template */
const OLD = ["sldIdLst", "custShowLst", "modifyVerifier", "extLst"];
/** How far the text of a place is from its edge, in points, if nothing says that */
const INSETS = { lIns: 7.2, tIns: 3.6, rIns: 7.2, bIns: 3.6 };
const USUAL_SIZE = 18;
/** The type of a place whose text runs from top to bottom. No slide of the app has any */
const VERTICAL = "vertical";
/** Of the width of a place. Nobody knows how wide the letters of its font are */
const SAFE = 0.94;

/** A place in a layout. `elements` say how it looks: its own first, then that of the master */
type Place = { type: string; index: string | null; elements: Element[]; style: Element | undefined };
type Layout = { path: string; type: string; colours: string; places: Place[] };

export function readDeckTemplate(bytes: Uint8Array): DeckFrame {
  const file = OfficeFile.open(bytes);
  const main = pathOf(file, "", ({ kind }) => kind === "officeDocument");
  file.unrelate("", ({ kind }) => ABOUT.includes(kind));
  file.unrelate(main, ({ kind }) => kind === "slide" || ABOUT.includes(kind));
  file.sweep();

  const presentation = file.read(main);
  const root = presentation.documentElement;
  for (const element of [...root.children]) if (OLD.includes(element.localName)) element.remove();
  const size = named(root, "sldSz")[0]!;
  const zoom = lengthOf(size, "cx") / SLIDE.width;
  const masters = named(root, "sldMasterId").map((id) => pathOf(file, main, isOf(id)));

  let notesMaster = file.related(main).find(({ kind }) => kind === "notesMaster")?.path;
  if (!notesMaster) {
    const added = addNotesMaster(file, main);
    notesMaster = added.path;
    graft(root, notesMasters(added.id), NAMES, named(root, "sldMasterIdLst")[0]!.nextSibling);
  }
  separateTheme(file, notesMaster, masters);
  return {
    ...{ file, main, zoom, notesMaster },
    layouts: chooseLayouts(masters.map((path) => readLayouts(file, path)), zoom),
    finish: (slides) => {
      graft(root, slides, NAMES, size);
      file.add(main, MAIN_TYPE, toXml(root));
    },
  };
}

const named = (element: Element | Document, name: string) => [...element.getElementsByTagNameNS(PRESENTATION, name)];
const drawn = (element: Element | undefined, name: string) => element?.getElementsByTagNameNS(DRAWING, name)[0];
const lengthOf = (element: Element, name: string) => toPoints(Number(element.getAttribute(name)));
const isOf = (element: Element) => {
  const wanted = element.getAttributeNS(RELATIONS, "id");
  return ({ id }: { id: string }) => id === wanted;
};

function pathOf(file: OfficeFile, from: string, isWanted: (related: { id: string; kind: string }) => boolean): string {
  const path = file.related(from).find(isWanted)?.path;
  if (!path || !file.has(path)) throw new Error("A part of the template is missing");
  return path;
}

/** PowerPoint refuses a file in which the notes have the theme of the slides, which other programs write. They get a copy. */
function separateTheme(file: OfficeFile, notesMaster: string, masters: string[]): void {
  const themeOf = (path: string) => file.related(path).find(({ kind }) => kind === "theme")?.path;
  const theme = themeOf(notesMaster);
  if (!theme || !masters.some((path) => themeOf(path) === theme)) return;
  const copy = file.free("ppt/theme/theme#.xml");
  file.add(copy, THEME_TYPE, toXml(file.read(theme).documentElement));
  file.unrelate(notesMaster, ({ kind }) => kind === "theme");
  file.relate(notesMaster, "theme", copy);
}

function readLayouts(file: OfficeFile, path: string): Layout[] {
  const master = file.read(path);
  const onMaster = placesIn(master);
  const styleOf = (kind: "title" | "body") => named(master, `${kind}Style`)[0];
  return named(master, "sldLayoutId").map((id) => {
    const layoutPath = pathOf(file, path, isOf(id));
    const layout = file.read(layoutPath);
    const places = placesIn(layout).map(({ type, index, element }): Place => {
      const kind = isTitle(type) ? "title" : isText(type) ? "body" : type;
      const above = onMaster.find((place) => place.type === kind);
      return { type, index, elements: [element, ...(above ? [above.element] : [])], style: isTitle(type) ? styleOf("title") : styleOf("body") };
    });
    const colours = named(layout, "clrMapOvr")[0];
    const type = layout.documentElement.getAttribute("type") ?? "";
    return { path: layoutPath, type, colours: colours ? toXml(colours) : COLOURED, places };
  });
}

const placesIn = (part: Document) =>
  named(part, "ph").flatMap((place) => {
    const element = place.closest("sp");
    const type = place.getAttribute("orient") === "vert" ? VERTICAL : (place.getAttribute("type") ?? "obj");
    return element ? [{ type, index: place.getAttribute("idx"), element }] : [];
  });

const isTitle = (type: string) => type === "title" || type === "ctrTitle";
const isText = (type: string) => ["obj", "body", "subTitle"].includes(type);
const titleOf = ({ places }: Layout) => places.find(({ type }) => isTitle(type));
/** A subtitle is meant for the text of a cover. Elsewhere, small places are for remarks. */
const textOf = ({ places }: Layout) =>
  places.find(({ type }) => type === "subTitle") ?? places.filter(({ type }) => isText(type)).toSorted((a, b) => areaOf(b) - areaOf(a))[0];
const areaOf = (place: Place) => insideOf(place).width * insideOf(place).height;

/**
 * Chooses the layouts by the types that PowerPoint gives to its own. A company may have drawn all of its layouts itself. These
 * have no type, so that the places in them count. New slides get the first master, so that its layouts come first
 */
function chooseLayouts(masters: Layout[][], zoom: number): DeckFrame["layouts"] {
  const all = masters.map((layouts) => layouts.filter(titleOf));
  const find = (type: string, findOwn: (layouts: Layout[]) => Layout | undefined) =>
    all.map((layouts) => layouts.find((layout) => layout.type === type) ?? findOwn(layouts)).find((layout) => layout !== undefined);

  // Most of the slide is for the text, and the title stands above it.
  const isAbove = (layout: Layout) => textOf(layout) !== undefined && insideOf(titleOf(layout)!).y < insideOf(textOf(layout)!).y;
  const content = find("obj", (layouts) => layouts.filter(isAbove).toSorted((a, b) => areaOf(textOf(b)!) - areaOf(textOf(a)!))[0]);
  if (!content || !textOf(content)) throw new Error("The template has no layout with a title and a text");
  const hasCover = ({ places }: Layout) => places.some(({ type }) => type === "ctrTitle" || type === "subTitle");
  const cover = find("title", (layouts) => layouts.find(hasCover) ?? layouts[0])!;
  const section = find("secHead", () => undefined) ?? cover;
  const titleOnly = find("titleOnly", (layouts) => layouts.find((layout) => !textOf(layout) && !hasCover(layout))) ?? content;
  return {
    cover: toSlideLayout(cover, zoom, true),
    section: toSlideLayout(section, zoom),
    content: toSlideLayout(content, zoom),
    // Without a text, everything else still stands where the text would.
    titleOnly: { ...toSlideLayout(titleOnly, zoom), room: toSlideLayout(content, zoom).room },
  };
}

/** The number of the slide is left out on a cover. */
function toSlideLayout(layout: Layout, zoom: number, isCover = false): SlideLayout {
  const [title, text] = [titleOf(layout)!, textOf(layout)];
  const shrunk = (box: Box): Box => ({ x: box.x / zoom, y: box.y / zoom, width: box.width / zoom, height: box.height / zoom });
  const roomOf = (place: Place) => shrunk(insideOf(place));
  const sized = (place: Place): TextRoom => {
    const { width, height } = roomOf(place);
    return { width: width * SAFE, height, size: sizeOf(place) / zoom };
  };
  const above = roomOf(title);
  const below = { ...above, y: above.y + above.height, height: Math.max(SLIDE.height - above.y - above.height, USUAL_SIZE * LINE) };
  return {
    path: layout.path,
    title: attributesOf(title),
    text: text ? attributesOf(text) : null,
    room: text ? roomOf(text) : below,
    titleRoom: sized(title),
    ...(text && { textRoom: sized(text), bullets: LEVELS.map((level) => hasBullet(text, level)) }),
    repeated: layout.places.flatMap(({ type, elements, ...place }) => {
      const paragraphs = [...elements[0]!.getElementsByTagNameNS(DRAWING, "p")];
      const isShown = (type === "sldNum" && !isCover) || (type === "ftr" && elements[0]!.textContent!.trim() !== "");
      if (!isShown) return [];
      const body = `<a:bodyPr/><a:lstStyle/>${paragraphs.map(toXml).join("")}`;
      return [{ name: type === "ftr" ? "Footer" : "Slide number", place: attributesOf({ type, ...place }), body }];
    }),
    colours: layout.colours,
  };
}

const attributesOf = ({ type, index }: { type: string; index: string | null }) =>
  [type !== "obj" && `type="${type}"`, index !== null && `idx="${index}"`].filter(Boolean).join(" ");

/** Where the text of a place stands. Its edge can't be seen, so that figures have to stand where the texts do */
function insideOf({ elements }: Place): Box {
  const place = elements.map((element) => element.querySelector("spPr > xfrm")).find((place) => place !== null);
  if (!place) throw new Error("A place in the template has no size");
  const [offset, extent] = [drawn(place, "off")!, drawn(place, "ext")!];
  const inset = (name: keyof typeof INSETS) => {
    const says = elements.map((element) => drawn(element, "bodyPr")).find((properties) => properties?.hasAttribute(name));
    return says ? lengthOf(says, name) : INSETS[name];
  };
  const [left, top] = [inset("lIns"), inset("tIns")];
  return {
    x: lengthOf(offset, "x") + left,
    y: lengthOf(offset, "y") + top,
    width: lengthOf(extent, "cx") - left - inset("rIns"),
    height: lengthOf(extent, "cy") - top - inset("bIns"),
  };
}

/** What a place says about a level of its texts, then its master, then the style of all */
const levelsOf = ({ elements, style }: Place, level: number) =>
  [...elements.map((element) => drawn(element, "lstStyle")), style].flatMap((styles) => drawn(styles, `lvl${level}pPr`) ?? []);

function sizeOf(place: Place): number {
  const said = levelsOf(place, 1).map((level) => drawn(level, "defRPr")?.getAttribute("sz")).find((size) => size);
  return said ? Number(said) / 100 : USUAL_SIZE;
}

function hasBullet(place: Place, level: number): boolean {
  const said = levelsOf(place, level).flatMap((level) => [...level.children].filter(({ localName }) => /^bu(None|Char|AutoNum|Blip)$/.test(localName)));
  return said.length > 0 && said[0]!.localName !== "buNone";
}
