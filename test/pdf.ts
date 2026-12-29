/**
 * Writes a PDF with one text on each page. An empty one stands for a page that was scanned. `encoding`
 * is for a text in Japanese whose font isn't in the file.
 */
export function makePdf(texts: (string | Buffer)[], encoding?: "90ms-RKSJ-H"): Buffer {
  const font = encoding
    ? `<< /Type /Font /Subtype /Type0 /BaseFont /Mincho /Encoding /${encoding} /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Mincho /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> >>] >>`
    : "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  const numberOf = (page: number) => 4 + 2 * page;
  const pages = texts.flatMap((text, page) => {
    const lines = Buffer.from(text).toString("latin1").split("\n");
    const shown = lines.map((line) => `<${Buffer.from(line, "latin1").toString("hex")}> Tj T*`).join(" ");
    const content = `BT /F 12 Tf 14 TL 20 1970 Td ${shown} ET`;
    return [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2000 2000] /Resources << /Font << /F 3 0 R >> >> /Contents ${numberOf(page) + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ];
  });
  const kids = texts.map((_, page) => `${numberOf(page)} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${texts.length} >>`,
    font,
    ...pages,
  ];
  let file = "%PDF-1.7\n";
  const places = objects.map((object, index) => {
    const place = file.length;
    file += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(place).padStart(10, "0")} 00000 n \n`;
  });
  const start = file.length;
  const size = objects.length + 1;
  file += `xref\n0 ${size}\n0000000000 65535 f \n${places.join("")}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}
