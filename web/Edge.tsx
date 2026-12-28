import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTexts } from "./language.ts";

/** How far an arrow key moves the edge, in rem */
const STEP = 1;

type Props = {
  /** What gets wider or narrower: the list on the left, a pane on the right, or one with an open file */
  of: "roster" | "pane" | "file";
};

/**
 * The edge of a list or a pane. The user drags it or moves it with the arrow keys, and a double
 * click brings the usual width back.
 *
 * The style sheet has the usual widths and the limits. This only sets the variable for the width
 * that the user wants, and remembers in the browser what came out of it.
 */
export function Edge({ of }: Props) {
  const texts = useTexts().sidebar;
  const edge = useRef<HTMLDivElement>(null);
  /** Where the mouse would be if the width were 0 */
  const origin = useRef(0);
  /** How much of the window it takes, in percent */
  const [share, setShare] = useState(0);
  const name = `--${of}-width`;
  const { style } = document.documentElement;
  /** Whether moving to the right makes it wider */
  const direction = of === "roster" ? 1 : -1;

  const part = () => edge.current!.closest(".panel") ?? edge.current!.previousElementSibling!;
  const width = () => part().getBoundingClientRect().width;
  // The width grows with the text.
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
  const show = (px: number) => style.setProperty(name, `${px / rem()}rem`);

  function restore() {
    style.setProperty(name, localStorage.getItem(name));
  }
  useLayoutEffect(restore, [name]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setShare(Math.round((100 * width()) / innerWidth)));
    observer.observe(part());
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, []);

  function keep() {
    // Beyond a limit of this window, it would grow in a larger one.
    show(width());
    localStorage.setItem(name, style.getPropertyValue(name));
  }

  function onPointerDown({ button, clientX, pointerId }: PointerEvent) {
    if (button !== 0) return;
    // The edge gets the moves over everything else, too.
    edge.current!.setPointerCapture(pointerId);
    origin.current = clientX - direction * width();
  }

  function onPointerMove({ clientX, pointerId }: PointerEvent) {
    if (!edge.current!.hasPointerCapture(pointerId)) return;
    show(direction * (clientX - origin.current));
  }

  function onRelease() {
    // A click alone changes nothing.
    if (style.getPropertyValue(name) !== (localStorage.getItem(name) ?? "")) keep();
  }

  function onKeyDown(event: KeyboardEvent) {
    const wanted = {
      ArrowLeft: width() - direction * STEP * rem(),
      ArrowRight: width() + direction * STEP * rem(),
      Home: 0,
      End: innerWidth,
    }[event.key];
    if (wanted === undefined) return;
    event.preventDefault();
    show(wanted);
    keep();
  }

  return (
    <div
      ref={edge}
      className="edge"
      role="separator"
      tabIndex={0}
      aria-label={of === "roster" ? texts.listWidth : texts.paneWidth}
      aria-orientation="vertical"
      aria-valuenow={share}
      title={texts.widthHint}
      onKeyDown={onKeyDown}
      // The keyboard stays where the user types.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onRelease}
      onDoubleClick={() => {
        localStorage.removeItem(name);
        restore();
      }}
    />
  );
}
