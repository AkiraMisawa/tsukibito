import type { SelectedLineRange } from "@pierre/diffs";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { changesIn, findStop, numberAfter, rangeOf, stopsIn, type LineNumbers, type Stop } from "./differenceLines.ts";

/** A file with its differences. `key` is also in `data-key` of its element */
type Part = {
  key: string;
  /** How many changes there are in it, for as long as it isn't drawn */
  count: number;
  isOpen: boolean;
  /** Whether the user has seen it as it is now */
  isSeen: boolean;
};

type Options = {
  /** What scrolls. It has the focus while the keys go from line to line */
  box: RefObject<HTMLElement | null>;
  parts: Part[];
  split: boolean;
  onOpen: (key: string) => void;
  /** Called whenever the user has gone somewhere, where nothing else may take them away. */
  onStay: () => void;
  onAdd: (key: string, lines: SelectedLineRange) => void;
  /** Marks a file as seen, which closes it, or takes the mark away. */
  onSee: (key: string) => void;
  /** Goes to the field for the number of a change. */
  onNumber: () => void;
  /** Goes back to the message. */
  onLeave: () => void;
};

/** What the user has marked with the keys. `to` is the line that moves */
type Cursor = { key: string; from: LineNumbers; to: LineNumbers };

type Drawn = { stops: Stop[]; changes: [first: number, last: number][] };
/** Finds a line in a file once it is drawn */
type Pick = (drawn: Drawn) => Stop | undefined;

const NOTHING: Drawn = { stops: [], changes: [] };
/** These scroll, as everywhere. The next arrow key goes on with what they have brought into view */
const SCROLLS = ["PageUp", "PageDown", "Home", "End", " "];

/** Goes through the differences of several files with the keys, and knows which change the user is at. */
export function useWalk(options: Options) {
  const { box, parts, split, onOpen, onStay, onAdd, onSee, onNumber, onLeave } = options;
  /** What the user has marked last. It stays while they are elsewhere */
  const cursor = useRef<Cursor>(null);
  /** The same on the screen, while the user goes through the lines */
  const [marks, setMarks] = useState<{ key: string; lines: SelectedLineRange } | null>(null);
  const isWalking = useRef(false);
  /** Whether nobody has scrolled since. Then the user is still at that line, also while they are in the message */
  const isThere = useRef(false);
  /** Which change the user is at, and how many there are */
  const [place, setPlace] = useState({ at: 0, total: 0 });
  /** What the screen shows of each file, until it is drawn again */
  const drawn = useRef(new Map<string, Drawn>());
  /** The files that can't be shown */
  const hidden = useRef(new Set<string>());
  /** Where to go once the file is drawn */
  const wanted = useRef<{ key: string; pick: Pick }>(null);
  /** How far below the edge the marked line is, to keep it there */
  const top = useRef(0);
  const frame = useRef(0);
  const latest = useRef(options);
  latest.current = options;

  const partOf = (key: string) => box.current!.querySelector(`[data-key="${CSS.escape(key)}"]`);

  function look(key: string): Drawn {
    const known = drawn.current.get(key);
    if (known) return known;
    const stops = stopsIn(partOf(key), latest.current.split);
    if (stops.length === 0) return NOTHING;
    const found = { stops, changes: changesIn(stops) };
    drawn.current.set(key, found);
    return found;
  }

  const countOf = ({ key, count }: Part) => (hidden.current.has(key) ? 0 : look(key).changes.length || count);
  const countAll = () => latest.current.parts.reduce((sum, part) => sum + countOf(part), 0);

  const topOf = ({ line }: Stop) => line.getBoundingClientRect().top - box.current!.getBoundingClientRect().top;

  /** The part of the screen in which nothing covers the lines */
  function view() {
    const { top, bottom } = box.current!.getBoundingClientRect();
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(box.current!);
    return { top: top + Number.parseFloat(scrollPaddingTop), bottom: bottom - Number.parseFloat(scrollPaddingBottom) };
  }

  function isInView({ line }: Stop): boolean {
    const { top, bottom } = view();
    const place = line.getBoundingClientRect();
    return place.top >= top - 1 && place.bottom <= bottom + 1;
  }

  /** The first stop that isn't above a place on the screen */
  function firstBelow(stops: Stop[], y: number): number {
    let [first, end] = [0, stops.length];
    while (first < end) {
      const middle = (first + end) >> 1;
      if (stops[middle]!.line.getBoundingClientRect().top < y - 1) first = middle + 1;
      else end = middle;
    }
    return first;
  }

  /** Where the marked line is now */
  function current(): (Drawn & { index: number; stop: Stop }) | null {
    if (!cursor.current || !box.current) return null;
    const found = look(cursor.current.key);
    if (found.stops.length === 0) return null;
    const index = findStop(found.stops, cursor.current.to);
    return { ...found, index, stop: found.stops[index]! };
  }

  /** The number of the change that the user is at, and whether they are in it or have passed it */
  function locate(): { at: number; isInside: boolean } {
    let before = 0;
    const { top } = view();
    const last = isThere.current ? current() : null;
    const here = last && (isWalking.current || isInView(last.stop)) ? last : null;
    for (const part of latest.current.parts) {
      const { stops, changes } = look(part.key);
      if (here && part.key === cursor.current!.key) {
        const passed = changes.filter(([first]) => first <= here.index);
        return { at: before + passed.length, isInside: (passed.at(-1)?.[1] ?? -1) >= here.index };
      }
      const count = countOf(part);
      // Without a marked line, it is the first change that isn't above what the user sees.
      if (!here && count > 0 && partOf(part.key)!.getBoundingClientRect().bottom > top) {
        const next = changes.findIndex(([, last]) => stops[last]!.line.getBoundingClientRect().bottom > top + 1);
        if (changes.length === 0 || next !== -1) return { at: before + Math.max(next, 0) + 1, isInside: true };
      }
      before += count;
    }
    return { at: before, isInside: true };
  }

  /** Brings the marks and the number in line with where the user is. */
  function update() {
    cancelAnimationFrame(frame.current);
    if (!box.current) return;
    const here = isWalking.current ? current() : null;
    if (here) {
      const { key, from } = cursor.current!;
      const [first, last] = [findStop(here.stops, from), here.index].sort((a, b) => a - b) as [number, number];
      const lines = rangeOf(here.stops[first]!, here.stops[last]!);
      setMarks((marks) => (marks?.key === key && isSame(marks.lines, lines) ? marks : { key, lines }));
      top.current = topOf(here.stop);
    } else setMarks(null);
    const total = countAll();
    const at = Math.min(Math.max(locate().at, 1), total);
    setPlace((place) => (place.at === at && place.total === total ? place : { at, total }));
  }

  function updateSoon() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(update);
  }

  /** Keeps the marked line where it is on the screen after something above it has changed. */
  function hold() {
    const here = isWalking.current ? current() : null;
    if (here) box.current!.scrollBy({ top: topOf(here.stop) - top.current, behavior: "instant" });
  }

  /** Marks a line, and brings it into view if it isn't. `isFar` brings what stands before it, too. */
  function mark(key: string, stop: Stop, { extends: isLonger = false, isFar = false } = {}) {
    const to = { old: stop.old, now: stop.now };
    onStay();
    isWalking.current = isThere.current = true;
    wanted.current = null;
    cursor.current = { key, from: isLonger ? cursor.current!.from : to, to };
    if (!isFar || isInView(stop)) stop.line.scrollIntoView({ block: "nearest", behavior: "instant" });
    else box.current!.scrollBy({ top: topOf(stop) - box.current!.clientHeight / 3, behavior: "instant" });
    update();
  }

  /** Marks a line of a file, which opens if necessary. */
  function goTo(key: string, pick: Pick) {
    const found = look(key);
    const stop = pick(found);
    if (stop) return mark(key, stop, { isFar: true });
    if (found !== NOTHING || hidden.current.has(key)) return;
    wanted.current = { key, pick };
    onOpen(key);
  }

  function goToChange(number: number) {
    let left = Math.min(Math.max(number, 1), countAll());
    for (const part of parts) {
      const count = countOf(part);
      const nth = left - 1;
      // A file can turn out to have fewer once it is drawn.
      const pick: Pick = ({ stops, changes }) => stops[(changes[nth] ?? changes.at(-1))?.[0] ?? 0];
      if (count > 0 && count >= left) return goTo(part.key, pick);
      left -= count;
    }
  }

  /** Begins where the user is looking, without moving it. */
  function begin() {
    onStay();
    box.current!.focus({ preventScroll: true });
    const here = current();
    if (here && isInView(here.stop)) {
      isWalking.current = isThere.current = true;
      // Only the line where they were. What they had marked is in the message already, or they didn't want it.
      cursor.current!.from = cursor.current!.to;
      return update();
    }
    const { top, bottom } = view();
    const inView = parts.flatMap(({ key }) => {
      const { stops } = look(key);
      const seen = stops.slice(firstBelow(stops, top), firstBelow(stops, bottom)).filter(isInView);
      return seen.map((stop) => ({ key, stop }));
    });
    const first = inView.find(({ stop }) => stop.isChanged) ?? inView[0];
    if (first) mark(first.key, first.stop);
    else goToChange(1);
  }

  function step(by: 1 | -1, isLonger: boolean) {
    const here = isWalking.current ? current() : null;
    if (!here) return begin();
    const { key } = cursor.current!;
    const next = here.stops[here.index + by];
    if (next) return mark(key, next, { extends: isLonger });
    // What goes along with a message is of one file.
    if (isLonger) return;
    const place = parts.findIndex((part) => part.key === key);
    const others = by === 1 ? parts.slice(place + 1) : parts.slice(0, place).reverse();
    const other = others.find((part) => countOf(part) > 0);
    if (other) goTo(other.key, ({ stops }) => stops.at(by === 1 ? 0 : -1));
  }

  function goToNext(by: 1 | -1) {
    if (!isWalking.current || !current()) {
      begin();
      // That is the next change already, unless there is none in view.
      if (current()?.stop.isChanged !== false) return;
    }
    const { at, isInside } = locate();
    const next = by === 1 ? at + 1 : isInside ? at - 1 : at;
    if (next >= 1 && next <= countAll()) goToChange(next);
  }

  /** Marks the file as seen and goes on with the next one that isn't. */
  function see() {
    if (!isWalking.current || !current()) return begin();
    const { key } = cursor.current!;
    const place = parts.findIndex((part) => part.key === key);
    onSee(key);
    if (parts[place]!.isSeen) return;
    const others = [...parts.slice(place + 1), ...parts.slice(0, place)];
    const next = others.find((part) => !part.isSeen && countOf(part) > 0);
    if (next) goTo(next.key, ({ stops, changes }) => stops[changes[0]?.[0] ?? 0]);
    else rest();
  }

  /** Marks nothing any more, such as while the user writes the message. */
  function rest() {
    wanted.current = null;
    isWalking.current = false;
    update();
  }

  /** Lets the user look at another place. */
  function scroll() {
    isThere.current = false;
    rest();
  }

  const isIn = () => isWalking.current || wanted.current !== null;

  function onKeyDown(event: KeyboardEvent) {
    const { key, shiftKey, ctrlKey, metaKey, altKey, target, currentTarget } = event;
    if (target !== currentTarget || ctrlKey || metaKey || altKey) return;
    if (SCROLLS.includes(key)) scroll();
    const act = {
      ArrowDown: () => step(1, shiftKey),
      ArrowUp: () => step(-1, shiftKey),
      n: () => goToNext(shiftKey ? -1 : 1),
      g: onNumber,
      v: see,
      Enter: () => marks && onAdd(marks.key, marks.lines),
      // Otherwise it closes the pane.
      Escape: isIn() ? onLeave : undefined,
    }[key.length === 1 ? key.toLowerCase() : key];
    if (!act) return;
    // The page would scroll.
    event.preventDefault();
    act();
  }

  /** Called after the lines of a file were drawn, or once it is known that they can't be. */
  function onDrawn(key: string, isShown: boolean) {
    drawn.current.delete(key);
    if (isShown) hidden.current.delete(key);
    else hidden.current.add(key);
    hold();
    if (wanted.current?.key === key) {
      const stop = wanted.current.pick(look(key));
      if (stop) mark(key, stop, { isFar: true });
      else if (!isShown) wanted.current = null;
    }
    updateSoon();
  }

  /** Called with each new version of a file. The marked lines get their new numbers. */
  function onVersion(key: string, before: string | undefined, after: string) {
    if (before === undefined || cursor.current?.key !== key) return;
    const renumber = ({ old, now }: LineNumbers) => ({ old, now: now && numberAfter(now, before, after) });
    cursor.current = { key, from: renumber(cursor.current.from), to: renumber(cursor.current.to) };
    hold();
    updateSoon();
  }

  // The library has drawn it before.
  useLayoutEffect(() => {
    drawn.current.clear();
    hold();
    updateSoon();
  }, [split, parts.map(({ key, count, isOpen }) => `${key} ${count} ${isOpen}`).join("\n")]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return {
    ...place,
    marks,
    /** Whether the user goes through the lines, or will once they are drawn */
    isIn,
    begin,
    /** Finds the line of a file that has a number now, or the closest one */
    lineAt: (key: string, number: number) => pickLine(number)(look(key))?.line,
    goToLine: (key: string, number: number) => goTo(key, pickLine(number)),
    goToChange,
    rest,
    scroll,
    onKeyDown,
    onDrawn,
    onVersion,
    onScroll: updateSoon,
  };
}

const pickLine = (now: number): Pick => ({ stops }) => stops[findStop(stops, { now })];

const isSame = (some: SelectedLineRange, others: SelectedLineRange) =>
  some.start === others.start && some.end === others.end && some.side === others.side && some.endSide === others.endSide;
