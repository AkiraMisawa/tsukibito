import { escape, OfficeFile } from "./file.ts";

export type Cell = string | number | null;

const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SHEET = "Sheet1";

/** The number that Excel has for its own way to write a day */
const DAY_FORMAT = 14;
const STYLES = `<styleSheet xmlns="${MAIN}">
<fonts count="1"><font><sz val="11"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="${DAY_FORMAT}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
</styleSheet>`;

/** Where the cells of a column stand below its head, `count` of them. The first column is 0 */
export const cellsOf = (column: number, count: number) => `${SHEET}!$${nameOf(column)}$2:$${nameOf(column)}$${count + 1}`;
export const headOf = (column: number) => `${SHEET}!$${nameOf(column)}$1`;

/** "A" for the first column, "AA" after "Z" */
const nameOf = (column: number): string =>
  (column < 26 ? "" : nameOf(Math.floor(column / 26) - 1)) + String.fromCharCode(65 + (column % 26));

/** The data behind a chart, which Word opens to edit it. `hasDays` is whether the first column has days */
export function toWorkbook(rows: Cell[][], hasDays: boolean): Uint8Array<ArrayBuffer> {
  const file = new OfficeFile();
  file.relate("", "officeDocument", "xl/workbook.xml");
  const sheet = file.relate("xl/workbook.xml", "worksheet", "xl/worksheets/sheet1.xml");
  file.relate("xl/workbook.xml", "styles", "xl/styles.xml");
  file.add(
    "xl/workbook.xml",
    `${TYPE}.sheet.main+xml`,
    `<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets><sheet name="${SHEET}" sheetId="1" r:id="${sheet}"/></sheets></workbook>`,
  );
  const lines = rows.map((row, line) => {
    const cells = row.map((cell, column) => {
      const place = `r="${nameOf(column)}${line + 1}"`;
      if (cell === null) return "";
      if (typeof cell === "number") return `<c ${place} s="${hasDays && column === 0 ? 1 : 0}"><v>${cell}</v></c>`;
      return `<c ${place} t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`;
    });
    return `<row r="${line + 1}">${cells.join("")}</row>`;
  });
  const widths = `<cols><col min="1" max="${rows[0]!.length}" width="14" customWidth="1"/></cols>`;
  file.add(
    "xl/worksheets/sheet1.xml",
    `${TYPE}.worksheet+xml`,
    `<worksheet xmlns="${MAIN}">${widths}<sheetData>${lines.join("")}</sheetData></worksheet>`,
  );
  file.add("xl/styles.xml", `${TYPE}.styles+xml`, STYLES);
  return file.save();
}
