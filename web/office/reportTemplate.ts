// Fills a template of Word with a report, such as that of a company.
import { OfficeFile } from "./file.ts";
import { LISTS_TYPE, MAIN_TYPE, NAMES, ownStyles, TEXT_AREA, TWENTIETHS, TYPE, WORD, type ReportFrame, type StyleName } from "./reportParts.ts";
import { graft, toXml } from "./xml.ts";

/** What the file says about itself, which isn't true for a new text, and who has commented on the old one */
const ABOUT = /^(core-properties|extended-properties|thumbnail|people|comments.*)$/;
/** What keeps others from changing the template */
const LOCKS = ["writeProtection", "documentProtection"];

export function readReportTemplate(bytes: Uint8Array): ReportFrame {
  const file = OfficeFile.open(bytes);
  const pathOf = (from: string, wanted: string) => file.related(from).find(({ kind, path }) => kind === wanted && file.has(path))?.path;
  const main = pathOf("", "officeDocument");
  const styles = main && pathOf(main, "styles");
  if (!main || !styles) throw new Error("A part of the template is missing");

  const text = file.read(main);
  const body = named(text, "body")[0];
  if (!body) throw new Error("The template isn't of Word");
  const before = toXml(text);
  // The last one is that of the pages at the end, with their size, header and footer.
  const pages = [...body.children].findLast(({ localName }) => localName === "sectPr");
  body.replaceChildren(...(pages ? [pages] : []));
  const after = toXml(text);
  // What only the old text needs, such as its pictures
  const isOld = (id: string) => before.includes(`"${id}"`) && !after.includes(`"${id}"`);
  file.unrelate("", ({ kind }) => ABOUT.test(kind));
  file.unrelate(main, ({ id, kind }) => ABOUT.test(kind) || isOld(id));
  file.sweep();
  unlock(file, pathOf(main, "settings"));

  const listed = pathOf(main, "numbering");
  const highest = (name: string, id: string) => (listed ? Math.max(0, ...named(file.read(listed), name).map((element) => Number(valueOf(element, id)))) : 0);
  return {
    ...{ file, main, area: pages ? areaOf(pages) : TEXT_AREA, styles: findStyles(file, styles) },
    firstList: highest("num", "numId") + 1,
    firstListLook: highest("abstractNum", "abstractNumId") + 1,
    finish: (written, { looks, lists }) => {
      graft(body, written, NAMES, pages);
      file.add(main, MAIN_TYPE, toXml(text.documentElement));
      addLists(file, main, listed, looks, lists);
    },
  };
}

const named = (element: Element | Document, name: string) => [...element.getElementsByTagNameNS(WORD, name)];
const valueOf = (element: Element | undefined, name: string) => element?.getAttributeNS(WORD, name) ?? null;

function unlock(file: OfficeFile, path: string | undefined): void {
  if (!path) return;
  const settings = file.read(path);
  for (const element of LOCKS.flatMap((name) => named(settings, name))) element.remove();
  file.add(path, `${TYPE}.settings+xml`, toXml(settings.documentElement));
}

function areaOf(pages: Element): ReportFrame["area"] {
  const [size, margins] = [named(pages, "pgSz")[0], named(pages, "pgMar")[0]];
  if (!size || !margins) return TEXT_AREA;
  // A header that is higher than its margin makes it negative.
  const length = (element: Element, name: string) => Math.abs(Number(valueOf(element, name))) / TWENTIETHS;
  return {
    width: length(size, "w") - length(margins, "left") - length(margins, "right") - length(margins, "gutter"),
    height: length(size, "h") - length(margins, "top") - length(margins, "bottom"),
  };
}

/** The ids of the styles by their names, which are the same in every language of Word. Those of the app are added where one is missing. */
function findStyles(file: OfficeFile, path: string): ReportFrame["styles"] {
  const part = file.read(path);
  const all = named(part, "style");
  const idOf = (style: Element) => valueOf(style, "styleId")!;
  const known = new Map(all.map((style) => [valueOf(named(style, "name")[0], "val")?.split(",")[0]!.trim().toLowerCase(), idOf(style)]));
  const normal = all.find((style) => valueOf(style, "type") === "paragraph" && /^(1|true|on)$/.test(valueOf(style, "default") ?? ""));
  const used = new Set(all.map(idOf));
  const added: string[] = [];
  const ids = ownStyles.map(({ id, name, write }): [StyleName, string] => {
    const theirs = known.get(name.toLowerCase());
    if (theirs) return [id, theirs];
    const free = used.has(id) ? `Own${id}` : id;
    added.push(write(free, normal ? idOf(normal) : "Normal"));
    return [id, free];
  });
  graft(part.documentElement, added.join(""), NAMES);
  file.add(path, `${TYPE}.styles+xml`, toXml(part.documentElement));
  return Object.fromEntries(ids) as ReportFrame["styles"];
}

/** Adds the lists to those of the template. How all lists look has to stand before the lists themselves. */
function addLists(file: OfficeFile, main: string, listed: string | undefined, looks: string, lists: string): void {
  if (!listed) {
    const path = file.free("word/numbering#.xml");
    file.relate(main, "numbering", path);
    return file.add(path, LISTS_TYPE, `<w:numbering ${NAMES}>${looks}${lists}</w:numbering>`);
  }
  const root = file.read(listed).documentElement;
  const after = (...names: string[]) => [...root.children].find(({ localName }) => names.includes(localName)) ?? null;
  graft(root, looks, NAMES, after("num", "numIdMacAtCleanup"));
  graft(root, lists, NAMES, after("numIdMacAtCleanup"));
  file.add(listed, LISTS_TYPE, toXml(root));
}
