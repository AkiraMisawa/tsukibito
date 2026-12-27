// The picture of the app. Electron, Windows and macOS don't take web/public/icon.svg, so its shapes are drawn here.
import { crc32, deflateSync } from "node:zlib";

/** The SVG is this wide and high. */
const VIEW = 32;

type Shape = { x: number; y: number; width: number; height: number; radius: number; color: number[]; opacity: number };

const SHAPES: Shape[] = [
  { x: 0, y: 0, width: 32, height: 32, radius: 8, color: [0x17, 0x19, 0x1c], opacity: 1 },
  { x: 7, y: 6, width: 9, height: 20, radius: 2, color: [0xff, 0xff, 0xff], opacity: 1 },
  { x: 19, y: 16, width: 6, height: 10, radius: 1.5, color: [0xff, 0xff, 0xff], opacity: 0.55 },
];

/** How much of a pixel a shape covers, from 0 to 1 */
function coverage({ x, y, width, height, radius }: Shape, px: number, py: number, scale: number) {
  const dx = Math.abs(px / scale - x - width / 2) - width / 2 + radius;
  const dy = Math.abs(py / scale - y - height / 2) - height / 2 + radius;
  const distance = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
  return Math.min(Math.max(0.5 - distance * scale, 0), 1);
}

function png(size: number, shapes: Shape[]): Buffer {
  const rowLength = 1 + size * 4; // Each row begins with its filter: 0 for none.
  const pixels = Buffer.alloc(rowLength * size);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      let [color, alpha] = [[0, 0, 0], 0];
      for (const shape of shapes) {
        const added = shape.opacity * coverage(shape, column + 0.5, row + 0.5, size / VIEW);
        const total = added + alpha * (1 - added);
        if (total) color = color.map((old, i) => (shape.color[i]! * added + old * alpha * (1 - added)) / total);
        alpha = total;
      }
      pixels.set([...color, alpha * 255].map(Math.round), row * rowLength + 1 + column * 4);
    }
  }
  const header = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]); // 8 bits each for red, green, blue and alpha
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  const chunk = (type: string, data: Buffer) => {
    const content = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([uint32(data.length), content, uint32(crc32(content))]);
  };
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The whole picture as PNG */
export const picture = (size: number) => png(size, SHAPES);

/** Only the bars, for the menu bar of a Mac, which chooses the color itself */
export const barsPicture = (size: number) => png(size, SHAPES.slice(1));

/** The picture for Windows */
export function ico(): Buffer {
  const pictures = [16, 32, 48, 256].map((size) => ({ size, data: picture(size) }));
  const list = Buffer.alloc(6 + 16 * pictures.length);
  list.writeUInt16LE(1, 2); // Icons, not cursors
  list.writeUInt16LE(pictures.length, 4);
  let offset = list.length;
  for (const [i, { size, data }] of pictures.entries()) {
    const entry = 6 + 16 * i;
    list.set([size % 256, size % 256], entry); // 0 stands for 256.
    list.writeUInt16LE(1, entry + 4); // Always 1
    list.writeUInt16LE(32, entry + 6); // Bits per pixel
    list.writeUInt32LE(data.length, entry + 8);
    list.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  }
  return Buffer.concat([list, ...pictures.map(({ data }) => data)]);
}

/** The picture for macOS */
export function icns(): Buffer {
  const parts = Object.entries({ ic07: 128, ic08: 256, ic09: 512 }).map(([type, size]) => {
    const data = picture(size);
    return Buffer.concat([Buffer.from(type), uint32(data.length + 8), data]);
  });
  const content = Buffer.concat(parts);
  return Buffer.concat([Buffer.from("icns"), uint32(content.length + 8), content]);
}

function uint32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}
