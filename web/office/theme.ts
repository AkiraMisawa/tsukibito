export const THEME_TYPE = "application/vnd.openxmlformats-officedocument.theme+xml";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006/main";

/** The first two accents are those of the charts on the screen */
const COLOURS = {
  ...{ dk1: "17191C", lt1: "FFFFFF", dk2: "3B4754", lt2: "F4F5F6" },
  ...{ accent1: "257DE0", accent2: "00B894", accent3: "C2410C", accent4: "7C5CD6", accent5: "B7791F", accent6: "5C626A" },
  ...{ hlink: "1D4FB8", folHlink: "1D4FB8" },
};

const FILL = `<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>`;
const line = (width: number) => `<a:ln w="${width}">${FILL}</a:ln>`;
/** Office wants three of each, for shapes of which there are none here. */
const FORMATS = `<a:fmtScheme name="Plain">
<a:fillStyleLst>${FILL.repeat(3)}</a:fillStyleLst>
<a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst>
<a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst>
<a:bgFillStyleLst>${FILL.repeat(3)}</a:bgFillStyleLst>
</a:fmtScheme>`;

/** The colours and the font of a file. Whoever changes them in Word changes all charts and texts with them. */
export function theme(font: string): string {
  const colours = Object.entries(COLOURS).map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`);
  const fonts = `<a:latin typeface="${font}"/><a:ea typeface="${font}"/><a:cs typeface=""/>`;
  return `<a:theme xmlns:a="${DRAWING}" name="Plain"><a:themeElements>
<a:clrScheme name="Plain">${colours.join("")}</a:clrScheme>
<a:fontScheme name="Plain"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme>
${FORMATS}
</a:themeElements></a:theme>`;
}
