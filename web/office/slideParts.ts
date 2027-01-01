// What a file of PowerPoint has besides its slides: the look of all of them, and the layouts that they fill.
import { BODY, INDENT, PARAGRAPH, SIZES, SUBTITLE, TITLES, type Box } from "../../shared/slidePlaces.ts";
import { SLIDE, TITLE_SIZES } from "../../shared/slides.ts";
import { colour, DRAWING, emu, faint, hundredths, NO_LINE, placeOf } from "./drawing.ts";
import { OfficeFile } from "./file.ts";
import { theme, THEME_TYPE } from "./theme.ts";

export const TYPE = "application/vnd.openxmlformats-officedocument.presentationml";
export const MAIN_TYPE = `${TYPE}.presentation.main+xml`;
export const PRESENTATION = "http://schemas.openxmlformats.org/presentationml/2006/main";
export const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const NAMES = `xmlns:a="${DRAWING}" xmlns:r="${RELATIONS}" xmlns:p="${PRESENTATION}"`;
const MAIN = "ppt/presentation.xml";
const MASTER = "ppt/slideMasters/slideMaster1.xml";

/** What a text in a template has room for, in points. `size` is the one that it has there */
export type TextRoom = { width: number; height: number; size: number };

/** A layout, and how slides fill it. Everything is measured in points of the slides in the app */
export type SlideLayout = {
  path: string;
  /** How a slide names the places for its title and its first text. null if it has none for a text */
  title: string;
  text: string | null;
  /** Where everything but the title stands */
  room: Box;
  /** What the texts of a template have room for. Not set where they are as in the app */
  titleRoom?: TextRoom;
  textRoom?: TextRoom;
  /** For each level of a list, whether it has a bullet */
  bullets?: boolean[];
  /** What each slide repeats from it, such as its number */
  repeated: { name: string; place: string; body: string }[];
  /** Which colours of the theme are the ground and the text */
  colours: string;
};

/** A file of PowerPoint that only needs its slides: the plain one of the app, or a template */
export type DeckFrame = {
  file: OfficeFile;
  /** The part that lists the slides */
  main: string;
  /** What a point of the app is there */
  zoom: number;
  layouts: Record<"cover" | "section" | "content" | "titleOnly", SlideLayout>;
  notesMaster: string;
  /** Writes the list of the slides, and with it the last part of the file. */
  finish: (slides: string) => void;
};

/** Comes with Windows and with Office on Macs. As wide as the guess for the texts takes it to be */
const FONT = "Meiryo UI";
/** The ids of masters and layouts begin here. */
const FIRST_ID = 2_147_483_648;
/** Of a list, one within the other */
export const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Between two lines, in thousandths of a percent. The font itself is higher than its letters */
export const LINES = 110_000;

const NO_GROUP = `<a:spLocks noGrp="1"/>`;
/** All that lies on a slide is one group. */
export const treeOf = (shapes: string) =>
  `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
/** With the colours of the master */
export const COLOURED = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";
const COLOURS = `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" ${[1, 2, 3, 4, 5, 6].map((number) => `accent${number}="accent${number}"`).join(" ")} hlink="hlink" folHlink="folHlink"/>`;
const GROUND = `<p:bg><p:bgPr>${colour("bg1")}<a:effectLst/></p:bgPr></p:bg>`;

/** The kinds of places in a layout, which the slides name to fill them */
export const PLACES = {
  title: `type="title"`,
  coverTitle: `type="ctrTitle"`,
  subtitle: `type="subTitle" idx="1"`,
  body: `idx="1"`,
  number: `type="sldNum" sz="quarter" idx="12"`,
  picture: `type="sldImg"`,
  notes: `type="body" idx="1"`,
};

/** A place that slides fill. `body` is the whole of its text, or empty for a picture */
export const holder = (id: number, name: string, place: string, looks: string, body: string, locks = NO_GROUP) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr>${locks}</p:cNvSpPr><p:nvPr><p:ph ${place}/></p:nvPr></p:nvSpPr><p:spPr>${looks}</p:spPr>${body && `<p:txBody>${body}</p:txBody>`}</p:sp>`;

const RECTANGLE = `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
const standing = (box: Box) => placeOf(box) + RECTANGLE;
/** Texts begin where their place does, as on the screen. */
export const NO_EDGES = `lIns="0" tIns="0" rIns="0" bIns="0"`;
const say = (text: string) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p>`;
const PAGE_NUMBER = `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="en-US"/><a:t>\u2039#\u203A</a:t></a:fld></a:p>`;

/** Not every program takes the fonts from the master. */
const fontsOf = (kind: "mn" | "mj") => `<a:latin typeface="+${kind}-lt"/><a:ea typeface="+${kind}-ea"/><a:cs typeface="+${kind}-cs"/>`;
const INK = colour("tx1");
const DIM = faint(65);
const looks = (size: number, more = "", fill = INK, kind: "mn" | "mj" = "mn") =>
  `<a:defRPr sz="${hundredths(size)}"${more}>${fill}${fontsOf(kind)}</a:defRPr>`;

/** At the lower right edge */
const NUMBER: Box = { x: 812, y: 502, width: 100, height: 18 };
const NOTES = { page: { width: 540, height: 720 }, picture: { x: 43, y: 56, width: 454, height: 255 }, text: { x: 43, y: 335, width: 454, height: 330 } };

const layouts = () => {
  const title = holder(2, "Title", PLACES.title, "", `<a:bodyPr/><a:lstStyle/>${say("Title")}`);
  const number = holder(5, "Slide number", PLACES.number, standing(NUMBER), numberBody);
  const cover = holder(
    ...([2, "Title", PLACES.coverTitle, standing(TITLES.cover)] as const),
    `<a:bodyPr anchor="b"/><a:lstStyle><a:lvl1pPr><a:defRPr sz="${hundredths(TITLE_SIZES.cover)}"/></a:lvl1pPr></a:lstStyle>${say("Title")}`,
  );
  const subtitle = holder(
    ...([3, "Subtitle", PLACES.subtitle, standing(SUBTITLE)] as const),
    `<a:bodyPr/><a:lstStyle><a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="${hundredths(SIZES[0])}">${DIM}</a:defRPr></a:lvl1pPr></a:lstStyle>${say("Subtitle")}`,
  );
  const content = holder(3, "Content", PLACES.body, "", `<a:bodyPr ${NO_EDGES}/><a:lstStyle/>${say("Text")}`);
  return [
    { type: "title", name: "Cover", shapes: cover + subtitle },
    { type: "obj", name: "Title and content", shapes: title + content + number },
    { type: "titleOnly", name: "Title only", shapes: title + number },
  ];
};
const numberBody = `<a:bodyPr ${NO_EDGES} anchor="b"/><a:lstStyle><a:lvl1pPr algn="r">${looks(10, "", DIM)}</a:lvl1pPr></a:lstStyle>${PAGE_NUMBER}`;

const layoutPath = (index: number) => `ppt/slideLayouts/slideLayout${index + 1}.xml`;

/** A file that looks like the slides in the app */
export function plainDeck(): DeckFrame {
  const file = new OfficeFile();
  file.relate("", "officeDocument", MAIN);
  file.add("ppt/theme/theme1.xml", THEME_TYPE, theme(FONT));
  file.relate(MAIN, "theme", "ppt/theme/theme1.xml");
  const master = file.relate(MAIN, "slideMaster", MASTER);
  const ids = layouts().map(({ type, name, shapes }, index) => {
    const path = layoutPath(index);
    file.relate(path, "slideMaster", MASTER);
    const tree = treeOf(shapes).replace("<p:cSld>", `<p:cSld name="${name}">`);
    file.add(path, `${TYPE}.slideLayout+xml`, `<p:sldLayout ${NAMES} type="${type}" preserve="1">${tree}${COLOURED}</p:sldLayout>`);
    return `<p:sldLayoutId id="${FIRST_ID + 1 + index}" r:id="${file.relate(MASTER, "slideLayout", path)}"/>`;
  });
  file.relate(MASTER, "theme", "ppt/theme/theme1.xml");
  addMaster(file, ids);
  const { path: notesMaster, id: notes } = addNotesMaster(file, MAIN);
  const [size, page] = [SLIDE, NOTES.page].map(({ width, height }) => `cx="${emu(width)}" cy="${emu(height)}"`);
  const masters = `<p:sldMasterIdLst><p:sldMasterId id="${FIRST_ID}" r:id="${master}"/></p:sldMasterIdLst>${notesMasters(notes)}`;
  const cover = { path: layoutPath(0), title: PLACES.coverTitle, text: PLACES.subtitle, room: SUBTITLE, repeated: [], colours: COLOURED };
  const number = { name: "Slide number", place: PLACES.number, body: `<a:bodyPr/><a:lstStyle/>${PAGE_NUMBER}` };
  const content = { path: layoutPath(1), title: PLACES.title, text: PLACES.body, room: BODY, repeated: [number], colours: COLOURED };
  return {
    file,
    main: MAIN,
    zoom: 1,
    layouts: { cover, section: cover, content, titleOnly: { ...content, path: layoutPath(2) } },
    notesMaster,
    finish: (slides) =>
      file.add(MAIN, MAIN_TYPE, `<p:presentation ${NAMES}>${masters}${slides}<p:sldSz ${size}/><p:notesSz ${page}/></p:presentation>`),
  };
}

export const notesMasters = (id: string) => `<p:notesMasterIdLst><p:notesMasterId r:id="${id}"/></p:notesMasterIdLst>`;

function addMaster(file: OfficeFile, layouts: string[]): void {
  const title = holder(2, "Title", PLACES.title, standing(TITLES.content), `<a:bodyPr ${NO_EDGES} anchor="t"><a:normAutofit/></a:bodyPr><a:lstStyle/>${say("Title")}`);
  const text = holder(3, "Text", PLACES.notes, standing(BODY), `<a:bodyPr ${NO_EDGES}><a:normAutofit/></a:bodyPr><a:lstStyle/>${say("Text")}`);
  const number = holder(4, "Slide number", PLACES.number, standing(NUMBER), numberBody);
  const titles = `<a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="105000"/></a:lnSpc><a:buNone/>${looks(TITLE_SIZES.content, ' b="1"', INK, "mj")}</a:lvl1pPr>`;
  const texts = LEVELS.map((level) => {
    const list = `<a:lnSpc><a:spcPct val="${LINES}"/></a:lnSpc><a:spcBef><a:spcPts val="${hundredths(PARAGRAPH * SIZES[0])}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="\u2022"/>`;
    const step = emu(INDENT * SIZES[0]);
    return `<a:lvl${level}pPr marL="${step * level}" indent="${-step}">${list}${looks(SIZES[0])}</a:lvl${level}pPr>`;
  });
  const others = LEVELS.map((level) => `<a:lvl${level}pPr>${looks(18)}</a:lvl${level}pPr>`);
  const styles = `<p:titleStyle>${titles}</p:titleStyle><p:bodyStyle>${texts.join("")}</p:bodyStyle><p:otherStyle>${others.join("")}</p:otherStyle>`;
  const tree = treeOf(title + text + number).replace("<p:cSld>", `<p:cSld>${GROUND}`);
  file.add(
    MASTER,
    `${TYPE}.slideMaster+xml`,
    `<p:sldMaster ${NAMES}>${tree}${COLOURS}<p:sldLayoutIdLst>${layouts.join("")}</p:sldLayoutIdLst><p:txStyles>${styles}</p:txStyles></p:sldMaster>`,
  );
}

/** The page with the slide and what the speaker says. Returns its path, and the id under which `main` names it */
export function addNotesMaster(file: OfficeFile, main: string): { path: string; id: string } {
  const path = "ppt/notesMasters/notesMaster1.xml";
  // Each master needs a theme of its own.
  const ownTheme = file.free("ppt/theme/theme#.xml");
  file.add(ownTheme, THEME_TYPE, theme(FONT));
  file.relate(path, "theme", ownTheme);
  const locks = `<a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/>`;
  const picture = holder(2, "Slide", PLACES.picture, `${standing(NOTES.picture)}<a:noFill/>${NO_LINE}`, "", locks);
  const text = holder(3, "Notes", PLACES.notes, standing(NOTES.text), `<a:bodyPr/><a:lstStyle/>${say("Notes")}`);
  const tree = treeOf(picture + text).replace("<p:cSld>", `<p:cSld>${GROUND}`);
  const style = `<p:notesStyle><a:lvl1pPr>${looks(12)}</a:lvl1pPr></p:notesStyle>`;
  file.add(path, `${TYPE}.notesMaster+xml`, `<p:notesMaster ${NAMES}>${tree}${COLOURS}${style}</p:notesMaster>`);
  return { path, id: file.relate(main, "notesMaster", path) };
}
