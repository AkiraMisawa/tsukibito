// Decides where everything in a diagram stands. It knows nothing of the screen, so that it can be tested with any diagram.
import type { Diagram, DiagramArrow, DiagramLook, DiagramPart, DiagramStage } from "../shared/diagram.ts";

export type TextKind = "name" | "note" | "tech" | "says" | "stage";

/** The width of a text in pixels */
export type Measure = (text: string, size: number, kind: TextKind) => number;

export type Point = { x: number; y: number };
export type Box = Point & { width: number; height: number };
export type PlacedText = Point & { text: string; size: number; kind: TextKind };

export type PlacedPart = Box & {
  part: DiagramPart;
  outside: boolean;
  /** Counts the stages of the system itself, for their colours */
  stage: number;
  isMain: boolean;
  /** `x` is that of the middle if the texts are centred, and the left edge otherwise */
  lines: PlacedText[];
  /** Where "×8" ends */
  many: (Point & { size: number }) | null;
  chart: Box | null;
};

export type PlacedArrow = {
  arrow: DiagramArrow;
  /** From each part to each part, with the points where it turns */
  lines: { points: Point[]; isMain: boolean }[];
  label: (Box & { size: number }) | null;
};

export type Layout = {
  width: number;
  height: number;
  direction: "right" | "down";
  /** The name of each stage and the line beside its parts */
  stages: { stage: DiagramStage; label: PlacedText; band: [Point, Point] }[];
  parts: PlacedPart[];
  arrows: PlacedArrow[];
};

const SCALES = { small: 0.86, medium: 1, large: 1.2 };
/** Of the room, how far a diagram is made smaller before it is laid out the other way */
export const SMALLEST = 0.8;
/** More room in pixels between two parts, and between two lines that touch the same part */
type Extra = { parts: number; lines: number };
const EXTRAS = [0, 20, 45, 80, 130];
/** How much higher a line of text is than its letters */
const LINE = 1.5;
/** Where the stack of a part that is there several times shows behind it */
export const STACK = 4;

/** What a frame takes that the user pulls: the parts that lie in it as a whole, and arrows only if there is no part */
export function takenBy(frame: Box, { parts, arrows }: Layout): { parts: PlacedPart[]; arrows: PlacedArrow[] } {
  const holds = ({ x, y, width = 0, height = 0 }: Point & Partial<Box>) =>
    x >= frame.x && y >= frame.y && x + width <= frame.x + frame.width && y + height <= frame.y + frame.height;
  const taken = parts.filter(holds);
  if (taken.length > 0) return { parts: taken, arrows: [] };
  return { parts: [], arrows: arrows.filter(({ label, lines }) => (label ? holds(label) : lines.some(({ points }) => points.every(holds)))) };
}

/** Lays a diagram out in the direction that the look names, or in the one that fits into a room of this width. */
export function layOut(diagram: Diagram, look: DiagramLook, measure: Measure, room: number): Layout {
  const lay = (direction: Layout["direction"]) => spread(diagram, look, measure, direction, room);
  if (look.direction !== "fit") return lay(look.direction);
  const right = lay("right");
  if (right.width * SMALLEST <= room) return right;
  const down = lay("down");
  return down.width < right.width ? down : right;
}

/** Finds the narrowest way in which nothing stands on something else, by giving parts and lines more room. */
function spread(diagram: Diagram, look: DiagramLook, measure: Measure, direction: Layout["direction"], room: number): Layout {
  const lay = (extra: Extra) => new Placing(diagram, look, measure, direction, room, extra);
  let best = lay({ parts: 0, lines: 0 });
  for (const most of EXTRAS) {
    if (best.faults === 0) break;
    for (const less of [...EXTRAS.filter((each) => each < most), most]) {
      for (const extra of [{ parts: most, lines: less }, { parts: less, lines: most }]) {
        const next = lay(extra);
        if (next.faults > best.faults || (next.faults === best.faults && next.layout.width >= best.layout.width)) continue;
        best = next;
      }
    }
  }
  return best.layout;
}

/**
 * Along is the direction of the stages, across is the one of the parts within a stage. So the same
 * steps do for both directions, and only the texts, which always run to the right, differ.
 */
type Cell = {
  part: DiagramPart;
  stage: number;
  row: number;
  along: number;
  across: number;
  /** Its size along and across */
  long: number;
  broad: number;
  /** The height of what stands in it */
  content: number;
  texts: { text: string; size: number; kind: TextKind }[];
};

/** Before is the side of a cell where the stages before it are. */
type Side = "before" | "after";

/** One line of an arrow: from one part to another */
type Way = {
  arrow: number;
  from: Cell;
  to: Cell;
  /** Set if it goes straight to the next part of the same stage */
  direct: boolean;
  leaves: Side;
  arrives: Side;
  /** The gaps between stages in which it turns, by the stage before. The same one twice if they are neighbours */
  gaps: [number, number];
  /** Where it passes the stages between them */
  lane: number;
};

type Port = { arrow: number; ports: Map<number, number> };

/** What an arrow does in a gap: it comes in at some places, turns once and goes out at others */
type Turn = { arrow: number; before: number[]; after: number[]; least: number; most: number; track: number };

type Gap = { before: number; after: number; turns: Turn[]; at: number };

/** Where the text of an arrow stands: beside the end of a line in a gap, or between two parts of a stage */
type Labelled = { way: Way; cell: Cell; side: Side } | { way: Way };

class Placing {
  readonly #diagram: Diagram;
  readonly #look: DiagramLook;
  readonly #measure: Measure;
  readonly #isDown: boolean;
  readonly #sizes: Record<TextKind, number>;
  readonly #scale: number;
  readonly #stages: Cell[][];
  readonly #cells = new Map<string, Cell>();
  readonly #ways: Way[] = [];
  /** By cell and side, and by arrow: where its line touches the cell */
  readonly #ports = new Map<string, Map<number, number>>();
  readonly #gaps: Gap[] = [];
  readonly #labels = new Map<number, Labelled>();
  readonly #extra: Extra;
  readonly layout: Layout;
  /** How much stands on something else */
  faults = 0;

  constructor(diagram: Diagram, look: DiagramLook, measure: Measure, direction: Layout["direction"], room: number, extra: Extra) {
    this.#extra = extra;
    this.#diagram = diagram;
    this.#look = look;
    this.#measure = measure;
    this.#isDown = direction === "down";
    const scale = SCALES[look.size];
    const isMain = look.colours === "main";
    this.#scale = scale;
    this.#sizes = {
      name: (isMain ? 15 : 14) * scale,
      note: 12.5 * scale,
      tech: 11.5 * scale,
      says: 12.5 * scale,
      stage: (isMain ? 13.5 : 12.5) * scale,
    };
    const column = (room < 520 ? 104 : 118) * scale;
    this.#stages = diagram.stages.map(({ parts }, stage) => parts.map((part, row) => this.#toCell(part, stage, row, column)));
    for (const cell of this.#stages.flat()) this.#cells.set(cell.part.id, cell);
    this.#findWays();
    this.#findLabels();
    this.#growCells();
    this.#stackCells();
    this.#findPorts();
    this.#findLanes();
    this.#findTurns();
    this.#spreadStages();
    this.layout = this.#finish();
  }

  /** The texts of a part, and the room that they need */
  #toCell(part: DiagramPart, stage: number, row: number, column: number): Cell {
    const { notes, tech, charts, colours } = this.#look;
    const lines = (text: string, kind: TextKind, room: number) =>
      this.#wrap(text, kind, room).map((text) => ({ text, kind, size: this.#sizes[kind] }));
    const texts = [
      ...lines(part.name, "name", column * 1.4),
      ...(notes && part.note ? lines(part.note, "note", column) : []),
      ...(tech && part.tech ? lines(part.tech, "tech", column) : []),
    ];
    const many = part.many ? this.#measure(`×${part.many}`, this.#sizes.name, "name") + 8 * this.#scale : 0;
    const widths = texts.map(({ text, size, kind }, index) => {
      const beside = index === 0 ? many * (colours === "stage" ? 2 : 1) : 0;
      return this.#measure(text, size, kind) + beside;
    });
    const chart = charts && part.chart ? CHART : { width: 0, height: 0 };
    const width = Math.ceil(Math.max(...widths, chart.width * this.#scale) + 2 * PADDING.x * this.#scale);
    const content = texts.reduce((sum, { size }) => sum + size * LINE, 0) + chart.height * this.#scale;
    const height = Math.ceil(content + 2 * PADDING.y * this.#scale);
    const [long, broad] = this.#isDown ? [height, width] : [width, height];
    return { part, stage, row, along: 0, across: 0, long, broad, content, texts };
  }

  /** Breaks a text. Japanese breaks anywhere, but not before what ends something, and not within a Latin word. */
  #wrap(text: string, kind: TextKind, room: number): string[] {
    const break_ = (room: number) => {
      const lines = [""];
      let used = 0;
      for (const word of text.match(/[\x21-\x7e\u00a1-\u024f]+|\s+|[^\x00-\u024f][\u3001\u3002\uff09\u300d\u30fc]*/g) ?? []) {
        const width = this.#measure(word, this.#sizes[kind], kind);
        if (used > 0 && used + width > room) {
          lines.push("");
          used = 0;
        }
        if (used === 0 && !word.trim()) continue;
        lines[lines.length - 1] += word;
        used += width;
      }
      return lines.map((line) => line.trim());
    };
    const lines = break_(room);
    // One or two letters alone on the last line look like a mistake.
    return lines.length > 1 && lines.at(-1)!.length < 3 ? break_(room + this.#sizes[kind] * 2.2) : lines;
  }

  #findWays(): void {
    const direct = new Set<string>();
    this.#diagram.arrows.forEach((arrow, index) => {
      for (const from of arrow.from.map((id) => this.#cells.get(id)!)) {
        for (const to of arrow.to.map((id) => this.#cells.get(id)!)) {
          const way = { arrow: index, from, to, direct: false, lane: 0 };
          if (from.stage < to.stage) {
            this.#ways.push({ ...way, leaves: "after", arrives: "before", gaps: [from.stage, to.stage - 1] });
          } else if (from.stage > to.stage) {
            this.#ways.push({ ...way, leaves: "before", arrives: "after", gaps: [from.stage - 1, to.stage] });
          } else {
            const between = `${from.stage} ${Math.min(from.row, to.row)}`;
            // There is room for one line between two parts. Others go around.
            const isDirect = Math.abs(from.row - to.row) === 1 && !direct.has(between);
            if (isDirect) direct.add(between);
            this.#ways.push({ ...way, direct: isDirect, leaves: "after", arrives: "after", gaps: [from.stage, from.stage] });
          }
        }
      }
    });
  }

  /** The text of an arrow stands where all its lines are one: at the part that it goes to, or that it comes from. */
  #findLabels(): void {
    this.#diagram.arrows.forEach(({ to, says }, index) => {
      if (!says) return;
      const way = this.#ways.find(({ arrow }) => arrow === index)!;
      if (way.direct) this.#labels.set(index, { way });
      else if (to.length > 1) this.#labels.set(index, { way, cell: way.from, side: way.leaves });
      else this.#labels.set(index, { way, cell: way.to, side: way.arrives });
    });
  }

  #widthOf(arrow: number): number {
    return this.#measure(this.#diagram.arrows[arrow]!.says, this.#sizes.says, "says");
  }

  /** The arrows that touch a side of a cell */
  #touching(cell: Cell, side: Side): number[] {
    const touching = this.#ways.filter(
      (way) => !way.direct && ((way.from === cell && way.leaves === side) || (way.to === cell && way.arrives === side)),
    );
    return [...new Set(touching.map(({ arrow }) => arrow))];
  }

  /** Makes room for the lines that touch a cell. All cells of a stage are as long as the longest one. */
  #growCells(): void {
    const each = this.#isDown ? (26 + this.#extra.lines) * this.#scale : this.#sizes.says * LINE;
    for (const cells of this.#stages) {
      const labels = this.#isDown ? [] : cells.map((cell) => 2 * (this.#directWidth(cell) + 10 * this.#scale));
      const long = Math.max(...cells.map(({ long }) => long), ...labels.filter((width) => width > 20 * this.#scale));
      for (const cell of cells) {
        cell.long = long;
        const most = Math.max(this.#touching(cell, "before").length, this.#touching(cell, "after").length);
        cell.broad = Math.max(cell.broad, most > 1 ? Math.ceil((most + 1) * each) : 0);
      }
    }
  }

  /** The width of the text between a cell and the next one of its stage */
  #directWidth(cell: Cell): number {
    const way = this.#directAfter(cell);
    return way && this.#labels.get(way.arrow)?.way === way ? this.#widthOf(way.arrow) : 0;
  }

  #directAfter({ stage, row }: Cell): Way | undefined {
    return this.#ways.find(
      ({ direct, from, to }) => direct && from.stage === stage && Math.min(from.row, to.row) === row,
    );
  }

  /** Places the cells of each stage across, with the middle of all stages on one line */
  #stackCells(): void {
    const scale = this.#scale;
    const isPassed = this.#ways.some(({ gaps: [first, last] }) => first !== last);
    const breadths = this.#stages.map((cells) => {
      let at = 0;
      for (const cell of cells) {
        cell.across = at;
        const width = this.#directWidth(cell);
        const along = this.#isDown ? width + 26 * scale : this.#sizes.says * LINE + 24 * scale;
        const isJoined = this.#directAfter(cell) !== undefined;
        at += cell.broad + (isJoined ? Math.max(along, 24 * scale) : ((isPassed ? 24 : 16) + this.#extra.parts) * scale);
      }
      const last = cells.at(-1)!;
      return last.across + last.broad;
    });
    const most = Math.max(...breadths);
    this.#stages.forEach((cells, stage) => {
      for (const cell of cells) cell.across += (most - breadths[stage]!) / 2;
    });
  }

  /** Decides where the lines touch the cells: in the order of where they come from, so that they don't cross there. */
  #findPorts(): void {
    const middle = ({ across, broad }: Cell) => across + broad / 2;
    for (const cell of this.#cells.values()) {
      for (const side of ["before", "after"] as const) {
        const touching = this.#touching(cell, side).map((arrow) => {
          const others = this.#ways
            .filter((way) => way.arrow === arrow && !way.direct)
            .flatMap(({ from, to }) => (from === cell ? [middle(to)] : to === cell ? [middle(from)] : []));
          return { arrow, from: others.reduce((sum, each) => sum + each, 0) / others.length };
        });
        touching.sort((a, b) => a.from - b.from || a.arrow - b.arrow);
        const ports = touching.map(({ arrow }, index): [number, number] => [
          arrow,
          cell.across + (cell.broad * (index + 1)) / (touching.length + 1),
        ]);
        this.#ports.set(`${cell.part.id} ${side}`, new Map(ports));
      }
    }
    // A line that turns by a few pixels looks like a mistake. It moves from the middle of a cell instead.
    for (const { arrow, from, to, leaves, arrives, direct } of this.#ways) {
      if (direct || leaves === arrives) continue;
      const [out, into] = [this.#portsOf(from, leaves), this.#portsOf(to, arrives)];
      if ((out.size > 1 && into.size > 1) || this.#ways.filter((way) => way.arrow === arrow).length > 1) continue;
      const [start, end] = [out.get(arrow)!, into.get(arrow)!];
      const isFromMoved = into.size > 1 || (out.size === 1 && from.broad > to.broad);
      if (Math.abs(start - end) > (isFromMoved ? from : to).broad / 5) continue;
      if (isFromMoved) out.set(arrow, end);
      else into.set(arrow, start);
    }
    // Two lines that change places would lie on each other, whichever turns first. More of them can hold each other
    // in a circle, which shows only later. So on a second try, all that come from both sides at the same height part.
    const isSecond = this.#extra.parts + this.#extra.lines > 0;
    const near = this.#ways.filter(({ gaps: [first, last], leaves, arrives }) => first === last && leaves !== arrives);
    near.forEach((way, index) => {
      const [before, after] = this.#endsOf(way);
      for (const other of near.slice(0, index)) {
        if (other.arrow === way.arrow || other.gaps[0] !== way.gaps[0]) continue;
        const [otherBefore, otherAfter] = this.#endsOf(other);
        const isClose = (a: Port, b: Port) => Math.abs(a.ports.get(a.arrow)! - b.ports.get(b.arrow)!) < 3;
        const meets = [isClose(before, otherAfter), isClose(after, otherBefore)];
        if (isSecond ? !meets.includes(true) : meets.includes(false)) continue;
        const { arrow, ports } = meets[0] ? before : otherBefore;
        const port = ports.get(arrow)!;
        const others = [...ports].filter(([other]) => other !== arrow).map(([, port]) => port);
        const roomAt = (place: number) => Math.min(...others.map((other) => Math.abs(other - place)));
        const [below, above] = [port + 8 * this.#scale, port - 8 * this.#scale];
        ports.set(arrow, roomAt(above) > roomAt(below) ? above : below);
      }
    });
  }

  /** Where a way touches the cell before the gap and the one after it */
  #endsOf({ arrow, from, to, leaves, arrives }: Way): [Port, Port] {
    const ends: [Port, Port] = [
      { arrow, ports: this.#portsOf(from, leaves) },
      { arrow, ports: this.#portsOf(to, arrives) },
    ];
    return leaves === "after" ? ends : [ends[1], ends[0]];
  }

  #portsOf(cell: Cell, side: Side): Map<number, number> {
    return this.#ports.get(`${cell.part.id} ${side}`)!;
  }

  /** Where the text of an arrow stands across, as far as that is known before the stages are placed */
  #labelRange(arrow: number, port: number): [number, number] {
    const { says } = this.#sizes;
    return this.#isDown
      ? [port + 5 * this.#scale, port + 11 * this.#scale + this.#widthOf(arrow)]
      : [port - says * 1.4, port - 2];
  }

  /** Finds a way for the arrows that pass stages: between two of their parts, or else below all of them. */
  #findLanes(): void {
    const scale = this.#scale;
    const passing = this.#ways.filter(({ gaps: [first, last] }) => first !== last);
    const span = ({ gaps }: Way) => [Math.min(...gaps), Math.max(...gaps)] as const;
    passing.sort((a, b) => span(a)[1] - span(a)[0] - (span(b)[1] - span(b)[0]) || a.arrow - b.arrow);
    const most = Math.max(...this.#stages.flat().map(({ across, broad }) => across + broad));
    const taken: Way[] = [];
    for (const way of passing) {
      const [first, last] = span(way);
      const start = this.#portsOf(way.from, way.leaves).get(way.arrow)!;
      const end = this.#portsOf(way.to, way.arrives).get(way.arrow)!;
      const passed = this.#stages.slice(first + 1, last + 1);
      const between = passed.flatMap((cells) =>
        cells.slice(1).flatMap((cell, index) => {
          const before = cells[index]!;
          return this.#directAfter(before) ? [] : (before.across + before.broad + cell.across) / 2;
        }),
      );
      // The first ones can be taken by others, or by the texts of the last part.
      const below = Array.from({ length: passing.length + 20 }, (_, index) => most + (18 + 12 * index) * scale);
      const isFree = (lane: number) => {
        const isClose = (other: number, room: number) => Math.abs(other - lane) < room * scale;
        const hitsPart = passed.some((cells) =>
          cells.some((cell, index) => {
            const next = cells[index + 1];
            const end = this.#directAfter(cell) && next ? next.across : cell.across + cell.broad;
            return lane > cell.across - 7 * scale && lane < end + 7 * scale;
          }),
        );
        if (hitsPart) return false;
        const hitsLane = taken.some((other) => {
          const [from, to] = span(other);
          return other.arrow !== way.arrow && isClose(other.lane, 10) && from <= last && first <= to;
        });
        if (hitsLane) return false;
        for (let gap = first; gap <= last; gap++) {
          for (const [cells, side] of [[this.#stages[gap]!, "after"], [this.#stages[gap + 1] ?? [], "before"]] as const) {
            for (const cell of cells) {
              for (const [arrow, port] of this.#portsOf(cell, side)) {
                if (arrow === way.arrow) continue;
                if (isClose(port, 7)) return false;
                const label = this.#labels.get(arrow);
                if (!label || !("cell" in label) || label.cell !== cell || label.side !== side) continue;
                const [from, to] = this.#labelRange(arrow, port);
                if (lane > from - 2 && lane < to + 2) return false;
              }
            }
          }
        }
        return true;
      };
      const cost = (lane: number) => {
        const turns = [start, end].filter((port) => Math.abs(port - lane) > 1).length;
        return Math.abs(lane - start) + Math.abs(lane - end) + turns * 30 * scale;
      };
      const own = taken.filter(({ arrow }) => arrow === way.arrow).map(({ lane }) => lane);
      const free = [start, end, ...own, ...between, ...below].filter(isFree).sort((a, b) => cost(a) - cost(b));
      way.lane = free[0] ?? below.at(-1)!;
      taken.push(way);
    }
  }

  /** Finds where the arrows turn in each gap between two stages, with as few crossings as possible. */
  #findTurns(): void {
    const turns: Map<number, { before: number[]; after: number[] }>[] = this.#stages.map(() => new Map());
    const add = (gap: number, arrow: number, side: Side, place: number) => {
      const turn = turns[gap]!.get(arrow) ?? { before: [], after: [] };
      turn[side].push(place);
      turns[gap]!.set(arrow, turn);
    };
    for (const { arrow, from, to, leaves, arrives, gaps: [first, last], lane, direct } of this.#ways) {
      if (direct) continue;
      // What leaves a cell on the side after it comes into the gap from before.
      add(first, arrow, leaves === "after" ? "before" : "after", this.#portsOf(from, leaves).get(arrow)!);
      add(last, arrow, arrives === "after" ? "before" : "after", this.#portsOf(to, arrives).get(arrow)!);
      if (first === last) continue;
      add(first, arrow, leaves, lane);
      add(last, arrow, arrives, lane);
    }
    for (const gap of turns) {
      const all = [...gap].map(([arrow, { before, after }]): Turn => {
        const places = [...before, ...after];
        return { arrow, before, after, least: Math.min(...places), most: Math.max(...places), track: 0 };
      });
      const bent = orderTurns(all.filter(({ least, most }) => most - least >= 1));
      this.faults += 10 * bent.flatMap((turn, index) => bent.slice(index + 1).map((next) => facing(turn, next, 4))).reduce((a, b) => a + b, 0);
      this.#gaps.push({ before: 0, after: 0, at: 0, turns: [...bent, ...all.filter((turn) => !bent.includes(turn))] });
    }
  }

  /** Places the stages along, with room between them for the turns and for the texts of the arrows. */
  #spreadStages(): void {
    const scale = this.#scale;
    for (const [arrow, label] of this.#labels) {
      if (!("cell" in label)) continue;
      const gap = this.#gaps[label.side === "after" ? label.cell.stage : label.cell.stage - 1]!;
      const isTip = label.cell === label.way.to;
      const text = this.#isDown ? this.#sizes.says * LINE : this.#widthOf(arrow);
      const side = label.side === "after" ? "before" : "after";
      gap[side] = Math.max(gap[side], text + (isTip ? 22 : 12) * scale);
    }
    let at = 0;
    this.#stages.forEach((cells, stage) => {
      for (const cell of cells) cell.along = at;
      const gap = this.#gaps[stage]!;
      const isLast = stage === this.#stages.length - 1;
      at += cells[0]!.long;
      // A tip needs room to be seen, and a stack stands out behind its part.
      gap.before = Math.max(gap.before, 15 * scale);
      gap.after = Math.max(gap.after, 15 * scale);
      gap.at = at + gap.before;
      const tracks = Math.max(0, ...gap.turns.map(({ track }) => track)) * TRACK * scale;
      if (!isLast || gap.turns.length > 0) at += Math.max(gap.before + tracks + gap.after, 34 * scale);
    });
  }

  /** The place of a side of a cell along */
  #edge({ along, long, part }: Cell, side: Side): number {
    const stack = part.many ? STACK : 0;
    if (side === "after") return along + long + (this.#isDown ? 0 : stack);
    return along - (this.#isDown ? stack : 0);
  }

  #pointsOf(way: Way): [number, number][] {
    const { arrow, from, to, leaves, arrives, gaps, lane, direct } = way;
    if (direct) {
      const along = from.along + from.long / 2;
      const [first, second] = from.row < to.row ? [from, to] : [to, from];
      const stack = second.part.many && !this.#isDown ? STACK : 0;
      const beside = first.part.many && this.#isDown ? STACK : 0;
      const ends = [first.across + first.broad + beside, second.across - stack];
      if (first !== from) ends.reverse();
      return ends.map((across): [number, number] => [along, across]);
    }
    const start = this.#portsOf(from, leaves).get(arrow)!;
    const end = this.#portsOf(to, arrives).get(arrow)!;
    const track = (stage: number) => {
      const gap = this.#gaps[stage]!;
      return gap.at + gap.turns.find((turn) => turn.arrow === arrow)!.track * TRACK * this.#scale;
    };
    const [first, last] = gaps;
    const turns: [number, number][] =
      first === last
        ? [[track(first), start], [track(first), end]]
        : [[track(first), start], [track(first), lane], [track(last), lane], [track(last), end]];
    return withoutStraight([[this.#edge(from, leaves), start], ...turns, [this.#edge(to, arrives), end]]);
  }

  #finish(): Layout {
    const scale = this.#scale;
    const { stages, arrows, main } = this.#diagram;
    const names = stages.map(({ name }) => this.#measure(name, this.#sizes.stage, "stage"));
    const head = this.#isDown ? Math.max(0, ...names) + 24 * scale : this.#sizes.stage * LINE + 14 * scale;
    const toPoint = (along: number, across: number): Point =>
      this.#isDown ? { x: head + across, y: along } : { x: along, y: head + across };
    const mainWays = new Set(this.#look.colours === "main" ? main.slice(1).map((id, index) => `${main[index]} ${id}`) : []);

    const inner = stages.map((_, index) => stages.slice(0, index).filter(({ outside }) => !outside).length);
    const parts = [...this.#cells.values()].map((cell): PlacedPart => {
      const { outside } = stages[cell.stage]!;
      const [width, height] = this.#isDown ? [cell.broad, cell.long] : [cell.long, cell.broad];
      const box = { ...toPoint(cell.along, cell.across), width, height };
      const isMain = this.#look.colours === "main" && main.includes(cell.part.id) && !outside;
      return { part: cell.part, outside, stage: inner[cell.stage]!, isMain, ...box, ...this.#fill(cell, box) };
    });
    const placed = arrows.map((arrow, index): PlacedArrow => {
      const ways = this.#ways.filter((way) => way.arrow === index);
      return {
        arrow,
        lines: ways.map((way) => ({
          points: this.#pointsOf(way).map(([along, across]) => toPoint(along, across)),
          isMain: mainWays.has(`${way.from.part.id} ${way.to.part.id}`),
        })),
        label: null,
      };
    });
    this.#placeLabels(placed, parts, toPoint);

    const labels = placed.flatMap(({ label }) => label ?? []);
    const points = placed.flatMap(({ lines }) => lines.flatMap(({ points }) => points));
    const right = [...parts, ...labels].map(({ x, width }) => x + width);
    const bottom = [...parts, ...labels].map(({ y, height }) => y + height);
    return {
      width: Math.ceil(Math.max(0, ...right, ...points.map(({ x }) => x), ...(this.#isDown ? [] : this.#headings(names))) + STACK),
      height: Math.ceil(Math.max(0, ...bottom, ...points.map(({ y }) => y)) + STACK),
      direction: this.#isDown ? "down" : "right",
      stages: stages.map((stage, index) => {
        const { along, long } = this.#stages[index]![0]!;
        const size = this.#sizes.stage;
        const text = { text: stage.name, size, kind: "stage" as const };
        if (this.#isDown) {
          const x = head - 10 * scale;
          return { stage, label: { ...text, x: 0, y: along + size * 1.1 }, band: [{ x, y: along }, { x, y: along + long }] };
        }
        const y = size * LINE;
        return { stage, label: { ...text, x: along, y: size }, band: [{ x: along, y }, { x: along + long, y }] };
      }),
      parts,
      arrows: placed,
    };
  }

  /** Where the names of the stages end, which can be longer than their parts */
  #headings(widths: number[]): number[] {
    return widths.map((width, stage) => this.#stages[stage]![0]!.along + width);
  }

  /** Places the texts of a part in its box. */
  #fill({ part, texts, content }: Cell, box: Box): Pick<PlacedPart, "lines" | "many" | "chart"> {
    const scale = this.#scale;
    const isCentred = this.#look.colours === "stage";
    const top = box.y + (isCentred ? (box.height - content) / 2 : PADDING.y * scale);
    const x = isCentred ? box.x + box.width / 2 : box.x + PADDING.x * scale;
    let y = top;
    const lines = texts.map((text): PlacedText => {
      y += text.size * LINE;
      return { ...text, x, y: y - text.size * 0.4 };
    });
    const { name } = this.#sizes;
    return {
      lines,
      many: part.many ? { x: box.x + box.width - PADDING.x * scale, y: top + name * 1.1, size: name } : null,
      chart:
        this.#look.charts && part.chart
          ? {
              x: box.x + PADDING.x * scale,
              y: y + 8 * scale,
              width: box.width - 2 * PADDING.x * scale,
              height: (CHART.height - 14) * scale,
            }
          : null,
    };
  }

  /** Finds a place for the text of each arrow beside its line, away from everything else if there is one. */
  #placeLabels(arrows: PlacedArrow[], parts: PlacedPart[], toPoint: (along: number, across: number) => Point): void {
    const size = this.#sizes.says;
    const height = size * 1.3;
    const names = this.#isDown ? toPoint(0, 0).x - 10 * this.#scale : 0;
    const choices = [...this.#labels].map(([arrow, label]) => {
      const width = this.#widthOf(arrow);
      const boxes = this.#placesFor(arrow, label, width, height, toPoint).map((place) => {
        const box = { ...place, width, height, size };
        const crossed = arrows.flatMap(({ lines }) => lines).filter(({ points }) => crosses(points, box)).length;
        const hidden = parts.filter((part) => overlap(box, part)).length + (box.x < names ? 1 : 0);
        return { box, cost: crossed + hidden * 10 };
      });
      return { arrow, boxes, chosen: boxes[0]! };
    });
    const total = () =>
      choices.reduce((sum, { chosen }, index) => {
        const met = choices.slice(index + 1).filter((other) => overlap(chosen.box, other.chosen.box)).length;
        return sum + chosen.cost + met * 10;
      }, 0);
    // One after the other takes its best place, until none has a better one.
    let least = total();
    for (let isBetter = true; isBetter && least > 0; ) {
      isBetter = false;
      for (const choice of choices) {
        const former = choice.chosen;
        for (const box of choice.boxes) {
          const before = choice.chosen;
          choice.chosen = box;
          const cost = total();
          if (cost < least) least = cost;
          else choice.chosen = before;
        }
        isBetter ||= choice.chosen !== former;
      }
    }
    this.faults += least;
    for (const { arrow, chosen } of choices) arrows[arrow]!.label = chosen.box;
  }

  /** Where the text of an arrow can stand, the best place first */
  #placesFor(
    arrow: number,
    label: Labelled,
    width: number,
    height: number,
    toPoint: (along: number, across: number) => Point,
  ): Point[] {
    const scale = this.#scale;
    const beside = 7 * scale;
    if (!("cell" in label)) {
      const [start, end] = this.#pointsOf(label.way).map(([along, across]) => toPoint(along, across)) as [Point, Point];
      const { x, y } = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      if (this.#isDown) return [{ x: x - width / 2 - 2 * scale, y: y - height - 2 }];
      return [{ x: x + beside, y: y - height / 2 }, { x: x - beside - width, y: y - height / 2 }];
    }
    const { cell, side, way } = label;
    const { x, y } = toPoint(this.#edge(cell, side), this.#portsOf(cell, side).get(arrow)!);
    const tip = (cell === way.to ? 14 : 6) * scale;
    const isAfter = side === "after";
    if (this.#isDown) {
      const top = isAfter ? y + tip - 2 * scale : y - tip - height + 2 * scale;
      return [{ x: x + beside, y: top }, { x: x - beside - width, y: top }];
    }
    const left = isAfter ? x + tip : x - tip - width;
    return [{ x: left, y: y - height - 2 }, { x: left, y: y + 3 }];
  }
}

const PADDING = { x: 11, y: 9 };
/** The room that a small chart takes in a part */
const CHART = { width: 132, height: 74 };
/** Between two lines side by side */
const TRACK = 11;
/** Up to this many turns in a gap, every order is tried */
const MOST_TRIED = 8;

/** Gives the turns in a gap an order in which few lines cross. */
function orderTurns(turns: Turn[]): Turn[] {
  let best = turns.toSorted((a, b) => a.least - b.least);
  const costs = new Map(best.map((turn) => [turn, new Map(best.map((other) => [other, costOf(turn, other)]))]));
  const costBefore = (turn: Turn, others: Turn[]) => {
    const own = costs.get(turn)!;
    return others.reduce((sum, other) => sum + own.get(other)!, 0);
  };
  const total = (order: Turn[]) => order.reduce((sum, turn, index) => sum + costBefore(turn, order.slice(index + 1)), 0);
  let least = total(best);
  if (turns.length <= MOST_TRIED) {
    // Leaves an order as soon as it can't be better any more
    const goOn = (order: Turn[], left: Turn[], cost: number) => {
      if (cost >= least) return;
      if (left.length === 0) [best, least] = [order, cost];
      for (const [index, turn] of left.entries()) {
        const others = left.toSpliced(index, 1);
        goOn([...order, turn], others, cost + costBefore(turn, others));
      }
    };
    goOn([], best, 0);
  } else {
    const take = (order: Turn[]) => {
      const cost = total(order);
      if (cost >= least) return false;
      [best, least] = [order, cost];
      return true;
    };
    // Every turn to every place, until that makes nothing better
    for (let isBetter = true; isBetter && least > 0; ) {
      isBetter = best.some((turn) => {
        const others = best.filter((other) => other !== turn);
        return others.some((_, at) => take(others.toSpliced(at, 0, turn))) || take([...others, turn]);
      });
    }
  }
  // Turns that don't meet can stand above each other.
  best.forEach((turn, index) => {
    const met = best.slice(0, index).filter(({ least, most }) => least - 8 < turn.most && turn.least - 8 < most);
    turn.track = Math.max(-1, ...met.map(({ track }) => track)) + 1;
  });
  return best;
}

/** How many lines cross if the first of two turns stands before the second */
function costOf(first: Turn, second: Turn): number {
  // Lines that come from before pass all turns before their own, and those after it on their way out.
  const crossed = (places: number[], turn: Turn) =>
    places.filter((place) => place > turn.least - 3 && place < turn.most + 3).length;
  return crossed(first.after, second) + crossed(second.before, first) + 10 * facing(first, second, 6);
}

/** How many lines come from both sides at the same height, so that they would lie on each other */
const facing = (first: Turn, second: Turn, room: number) =>
  second.before.filter((place) => first.after.some((each) => Math.abs(each - place) < room)).length;

/** Leaves out the points at which a line doesn't turn. */
function withoutStraight(all: [number, number][]): [number, number][] {
  const points = all.filter(([along, across], index) => {
    const before = all[index - 1];
    return !before || Math.abs(before[0] - along) + Math.abs(before[1] - across) >= 0.5;
  });
  return points.filter((point, index) => {
    const [before, after] = [points[index - 1], points[index + 1]];
    if (!before || !after) return true;
    return ![0, 1].some((axis) => Math.abs(before[axis]! - point[axis]!) < 0.5 && Math.abs(point[axis]! - after[axis]!) < 0.5);
  });
}

export const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether a line, which only runs along and across, goes through a box */
export const crosses = (points: Point[], box: Box) =>
  points.slice(1).some((point, index) => {
    const before = points[index]!;
    const [x, y] = [Math.min(point.x, before.x), Math.min(point.y, before.y)];
    return overlap(box, { x, y, width: Math.abs(point.x - before.x) || 0.01, height: Math.abs(point.y - before.y) || 0.01 });
  });
