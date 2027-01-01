import { strToU8, zipSync } from "fflate";

const OFFICE = "application/vnd.openxmlformats-officedocument";
const RELATION = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PRESENTATION = "http://schemas.openxmlformats.org/presentationml/2006/main";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const NAMES = `xmlns:a="${DRAWING}" xmlns:r="${RELATION}" xmlns:p="${PRESENTATION}"`;
const WORDS = `xmlns:w="${WORD}" xmlns:r="${RELATION}"`;

/** A part of a file of Office: what it says, its type if it isn't plain XML, and the kinds and paths of what it refers to, as rId1 and so on */
type Part = { is: string; type?: string; leads?: [kind: string, path: string][] };

/** Packs a file as Office does, with an entry for a folder, which other programs add. */
function pack(main: string, parts: Record<string, Part>): Buffer {
  const types = Object.entries(parts).flatMap(([path, { type }]) => (type ? `<Override PartName="/${path}" ContentType="${OFFICE}.${type}+xml"/>` : []));
  const endings = `<Default Extension="xml" ContentType="application/xml"/><Default Extension="PNG" ContentType="image/png"/>`;
  const leading = { "": { leads: [["officeDocument", main], ["extended-properties", "docProps/app.xml"]] } as Pick<Part, "leads">, ...parts };
  const relations = Object.entries(leading).flatMap(([from, { leads }]) => {
    if (!leads) return [];
    const written = leads.map(([kind, path], index) => `<Relationship Id="rId${index + 1}" Type="${RELATION}/${kind}" Target="/${path}"/>`);
    const [, folder = "", name = ""] = /^(.*\/)?([^/]*)$/.exec(from)!;
    return [[`${folder}_rels/${name}.rels`, `<Relationships xmlns="${PACKAGE}/relationships">${written.join("")}</Relationships>`]];
  });
  const all: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="${PACKAGE}/content-types">${endings}${types.join("")}</Types>`,
    ...Object.fromEntries(relations),
    ...Object.fromEntries(Object.entries(parts).map(([path, { is }]) => [path, is])),
    "docProps/app.xml": "<Properties><Company>Old</Company></Properties>",
  };
  return Buffer.from(zipSync({ "ppt/": new Uint8Array(), ...Object.fromEntries(Object.entries(all).map(([path, text]) => [path, strToU8(text)])) }));
}

const THEME = `<a:theme xmlns:a="${DRAWING}" name="Harbour"/>`;
/** The places in points: x, y, width, height */
type Place = [holder: string, box: number[], says?: string, more?: string];

const shape = ([holder, box, says = "", more = ""]: Place) => {
  const [x, y, width, height] = box.map((points) => points * 12_700);
  const place = `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>`;
  const text = `<p:txBody><a:bodyPr${more.startsWith(" ") ? more : ""}/><a:lstStyle>${more.startsWith(" ") ? "" : more}</a:lstStyle><a:p><a:r><a:t>${says}</a:t></a:r></a:p></p:txBody>`;
  return `<p:sp><p:nvSpPr><p:cNvPr id="2" name="A"/><p:cNvSpPr/><p:nvPr><p:ph ${holder}/></p:nvPr></p:nvSpPr><p:spPr>${place}</p:spPr>${text}</p:sp>`;
};
const tree = (places: Place[]) => `<p:cSld><p:spTree>${places.map(shape).join("")}</p:spTree></p:cSld>`;

export const FOOTER = "Internal use only";
const LAYOUTS: Record<string, Place[]> = {
  // A remark comes before the text, as others may have drawn it.
  Text: [
    ['type="title"', [30, 20, 660, 40]],
    ['type="body" idx="13"', [30, 470, 660, 20]],
    ['idx="1"', [30, 90, 330, 300], "", ' lIns="0" tIns="0" rIns="0" bIns="0"'],
    ['type="ftr" idx="11"', [240, 505, 200, 20], FOOTER],
    ['type="sldNum" idx="12"', [640, 505, 50, 20], "2"],
  ],
  Section: [['type="title"', [30, 200, 660, 60]], ['type="body" idx="1"', [30, 270, 660, 40]]],
  Picture: [['type="pic" idx="1"', [0, 0, 720, 540]]],
  Cover: [
    ['type="ctrTitle"', [30, 150, 300, 40]],
    ['type="subTitle" idx="1"', [30, 260, 660, 60], "", '<a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr>'],
    ['type="ftr" idx="11"', [240, 505, 200, 20], FOOTER],
    ['type="sldNum" idx="12"', [640, 505, 50, 20], "1"],
  ],
  Title: [['type="title"', [30, 20, 660, 40]], ['type="ftr" idx="11"', [240, 505, 200, 20]]],
};
/** What PowerPoint calls the layouts that it has made itself */
const TYPES: Record<string, string> = { Text: "obj", Section: "secHead", Cover: "title", Title: "titleOnly" };

/**
 * A template of 720 by 540 points, with an old slide, a lock and the theme of the slides for the notes. Its layouts have
 * no types, as those of a company that has drawn them itself, unless `isTyped`. Then it has no notes either
 */
export function deckTemplate({ isTyped = false, only = Object.keys(LAYOUTS) }: { isTyped?: boolean; only?: string[] } = {}): Buffer {
  const master = "ppt/slideMasters/slideMaster1.xml";
  const theme = "ppt/theme/theme1.xml";
  const notes = "ppt/notesMasters/notesMaster1.xml";
  const old = "ppt/slides/slide1.xml";
  const layouts = only.map((name) => [name, `ppt/slideLayouts/${name}.xml`] as const);
  const places: Place[] = [['type="title"', [30, 20, 660, 40]], ['type="body" idx="1"', [30, 90, 660, 300]]];
  const styles = `<p:titleStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:buNone/><a:defRPr sz="2000"/></a:lvl1pPr><a:lvl2pPr><a:buChar char="-"/></a:lvl2pPr></p:bodyStyle>`;
  const parts: Record<string, Part> = {
    "ppt/presentation.xml": {
      type: "presentationml.template.main",
      leads: [["slideMaster", master], ["slide", old], ["viewProps", "ppt/viewProps.xml"], ...(isTyped ? [] : [["notesMaster", notes] as [string, string]])],
      is: `<p:presentation ${NAMES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${isTyped ? "" : `<p:notesMasterIdLst><p:notesMasterId r:id="rId4"/></p:notesMasterIdLst>`}<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:modifyVerifier saltData="AAAA"/></p:presentation>`,
    },
    "ppt/viewProps.xml": { is: "<p:viewPr/>" },
    [theme]: { type: "theme", is: THEME },
    [master]: {
      leads: [["theme", theme], ...layouts.map(([, path]): [string, string] => ["slideLayout", path])],
      is: `<p:sldMaster ${NAMES}>${tree(places)}<p:sldLayoutIdLst>${layouts.map((_, index) => `<p:sldLayoutId id="${2147483649 + index}" r:id="rId${index + 2}"/>`).join("")}</p:sldLayoutIdLst><p:txStyles>${styles}</p:txStyles></p:sldMaster>`,
    },
    ...Object.fromEntries(
      layouts.map(([name, path]): [string, Part] => {
        const type = isTyped && TYPES[name] ? ` type="${TYPES[name]}"` : "";
        return [path, { leads: [["slideMaster", master]], is: `<p:sldLayout ${NAMES}${type}>${tree(LAYOUTS[name]!)}</p:sldLayout>` }];
      }),
    ),
    ...(!isTyped && { [notes]: { leads: [["theme", theme]], is: `<p:notesMaster ${NAMES}>${tree([])}</p:notesMaster>` } }),
    [old]: { leads: [["slideLayout", layouts[0]![1]], ["image", "ppt/media/old.PNG"]], is: `<p:sld ${NAMES}>${tree([['type="title"', [0, 0, 1, 1], "Old"]])}</p:sld>` },
    "ppt/media/old.PNG": { is: "Old" },
  };
  return pack("ppt/presentation.xml", parts);
}

const style = (id: string, name: string, more = "") => `<w:style w:type="paragraph" w:styleId="${id}"${more}><w:name w:val="${name}"/></w:style>`;

/** A template as Word writes it in Japan: styles with ids of their own, some of which are missing. With an old text and a lock, and with lists if they are wanted */
export function reportTemplate({ hasLists = false } = {}): Buffer {
  const old = `<w:p><w:r><w:t>Old</w:t></w:r><w:drawing r:embed="rId3"/></w:p>`;
  const pages = `<w:sectPr><w:headerReference w:type="default" r:id="rId4"/><w:pgSz w:w="10000" w:h="14000"/><w:pgMar w:top="1000" w:bottom="1000" w:left="2000" w:right="2000" w:gutter="0"/></w:sectPr>`;
  const list = `<w:abstractNum w:abstractNumId="7"/><w:num w:numId="3"><w:abstractNumId w:val="7"/></w:num><w:numIdMacAtCleanup w:val="1"/>`;
  return pack("word/document.xml", {
    "word/document.xml": {
      type: "wordprocessingml.template.main",
      leads: [
        ["styles", "word/styles.xml"], ["settings", "word/settings.xml"], ["image", "word/media/old.PNG"], ["header", "word/header1.xml"], ["comments", "word/comments.xml"],
        ...(hasLists ? [["numbering", "word/numbering.xml"] as [string, string]] : []),
      ],
      is: `<w:document ${WORDS}><w:body>${old}${pages}</w:body></w:document>`,
    },
    // The app's own id for a caption is taken by something else.
    "word/styles.xml": { is: `<w:styles ${WORDS}>${style("a", "Normal", ' w:default="1"')}${style("1", "heading 1")}${style("a3", "Title,Name")}${style("Caption", "Remark")}</w:styles>` },
    "word/settings.xml": { is: `<w:settings ${WORDS}><w:writeProtection w:recommended="1"/><w:zoom w:percent="100"/></w:settings>` },
    "word/header1.xml": { is: `<w:hdr ${WORDS}><w:p><w:r><w:t>${FOOTER}</w:t></w:r></w:p></w:hdr>` },
    "word/comments.xml": { is: `<w:comments ${WORDS}/>` },
    "word/media/old.PNG": { is: "Old" },
    ...(hasLists && { "word/numbering.xml": { is: `<w:numbering ${WORDS}>${list}</w:numbering>` } }),
  });
}
