import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Slide } from "../shared/slides.ts";
import { useTexts } from "./language.ts";
import type { SlideFigures } from "./slideFigures.ts";
import { SlideSheet } from "./SlideSheet.tsx";
import { SlideNotes } from "./SlidesView.tsx";

type Props = { slides: Slide[]; figures: SlideFigures; onClose: () => void };

/** How many slides each key goes on */
const STEPS: Record<string, number> = {
  ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, Enter: 1,
  ArrowLeft: -1, ArrowUp: -1, PageUp: -1, Backspace: -1,
  Home: -Infinity, End: Infinity,
};

/** The slides one after the other, on the whole screen */
export function Presentation({ slides, figures, onClose }: Props) {
  const texts = useTexts().project.slides;
  const dialog = useRef<HTMLDialogElement>(null);
  /** All of the dialog, because a dialog itself can't take the whole screen */
  const screen = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [hasNotes, setHasNotes] = useState(false);
  const slide = slides[Math.min(at, slides.length - 1)]!;
  const go = (steps: number) => setAt((at) => Math.min(Math.max(at + steps, 0), slides.length - 1));

  useEffect(() => {
    const shown = dialog.current!;
    shown.showModal();
    // Otherwise the first button has the keys, and Space would press it.
    screen.current!.focus();
    // Where a browser refuses this, the slides fill its window.
    screen.current!.requestFullscreen().catch(() => {});
    // Escape leaves the whole screen first, and nobody wants to press it twice.
    const end = () => document.fullscreenElement === null && shown.close();
    document.addEventListener("fullscreenchange", end);
    return () => document.removeEventListener("fullscreenchange", end);
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    const steps = STEPS[event.key];
    const isPressed = (event.key === " " || event.key === "Enter") && (event.target as HTMLElement).closest("button");
    if (steps === undefined || isPressed || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    go(steps);
  }

  return (
    <dialog ref={dialog} className="presentation" aria-label={texts.presentation} onKeyDown={onKeyDown} onClose={onClose}>
      <div ref={screen} className="presentation-screen" tabIndex={-1}>
        <div className="presented" onClick={({ target }) => (target as HTMLElement).closest("a") || go(1)}>
          <SlideSheet slide={slide} number={slides.indexOf(slide) + 1} figures={figures} />
        </div>
        {hasNotes && (
          <div className="presented-notes">
            {slide.notes.length > 0 ? <SlideNotes slide={slide} /> : <p className="dim">{texts.noNotes}</p>}
          </div>
        )}
        <div className="presentation-bar">
          <span role="status">{texts.place(slides.indexOf(slide) + 1, slides.length)}</span>
          <button type="button" className="plain" onClick={() => go(-1)}>
            {texts.before}
          </button>
          <button type="button" className="plain" onClick={() => go(1)}>
            {texts.next}
          </button>
          <button type="button" className="plain" aria-pressed={hasNotes} onClick={() => setHasNotes(!hasNotes)}>
            {texts.notes}
          </button>
          <button type="button" className="plain" onClick={() => dialog.current!.close()}>
            {texts.end}
          </button>
        </div>
      </div>
    </dialog>
  );
}
