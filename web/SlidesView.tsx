import { useContext, useMemo, useState } from "react";
import { placeSlide } from "../shared/slidePlaces.ts";
import { blocksOf, isText, readSlides, type Slide } from "../shared/slides.ts";
import { Source } from "./FigureView.tsx";
import { useTexts } from "./language.ts";
import type { Passage } from "./passages.ts";
import { PassageField, PassageTools, RewrittenContext } from "./PassageView.tsx";
import { Presentation } from "./Presentation.tsx";
import { tablesOf, useSlideFigures, type SlideFigures } from "./slideFigures.ts";
import { passageOf, SlideSheet, SlideTexts } from "./SlideSheet.tsx";

const MAX_PROBLEMS = 5;

/** Slides one below the other, each with what the speaker says */
export default function SlidesView({ text, rewritable }: { text: string; rewritable: boolean }) {
  const texts = useTexts().project.slides;
  const { slides, problems } = useMemo(() => readSlides(text), [text]);
  const figures = useSlideFigures(slides);
  const [presenting, setPresenting] = useState(false);
  if (!figures) return null;

  const more = problems.length - MAX_PROBLEMS;
  return (
    <div className="slides">
      {slides.length > 0 && (
        <div className="slides-bar">
          <button type="button" onClick={() => setPresenting(true)}>
            {texts.present}
          </button>
          <span className="dim small">{texts.count(slides.length)}</span>
        </div>
      )}
      {(slides.length === 0 || problems.length > 0) && (
        <div className="notice">
          {slides.length === 0 && <p>{texts.empty}</p>}
          {problems.slice(0, MAX_PROBLEMS).map(({ line, reason }) => (
            <p key={line}>{texts.leftOut(line, texts.reasons[reason])}</p>
          ))}
          {more > 0 && <p>{texts.more(more)}</p>}
        </div>
      )}
      <div className="slides-all">
        {slides.map((slide, index) => (
          <OneSlide
            key={index}
            slide={slide}
            number={index + 1}
            end={slides[index + 1]?.title.position!.start.offset ?? text.length}
            figures={figures}
            rewritable={rewritable}
          />
        ))}
      </div>
      {presenting && <Presentation slides={slides} figures={figures} onClose={() => setPresenting(false)} />}
    </div>
  );
}

type Props = {
  slide: Slide;
  number: number;
  /** Where the text of the next one begins */
  end: number;
  figures: SlideFigures;
  rewritable: boolean;
};

function OneSlide({ slide, number, end, figures, rewritable }: Props) {
  const texts = useTexts().project.slides;
  const writing = useContext(RewrittenContext)?.writing;
  const { isTooMuch } = useMemo(() => placeSlide(slide, tablesOf(figures)), [slide, figures]);
  /** What the user rewrites on this slide. On the slide itself, the field would be too small. */
  const written = writing && writing !== "all" && writing.start >= passageOf([slide.title]).start && writing.start < end ? writing : null;
  const sources = new Map(
    blocksOf(slide).flatMap((block) => {
      const figure = block.kind === "figure" ? figures.get(block.node.url) : undefined;
      return figure && figure.kind !== "none" ? [[figure.file, figure.updatedAt] as const] : [];
    }),
  );
  const notes = slide.notes.length > 0 ? passageOf(slide.notes) : null;
  const toolsFor = (passage: Passage) => rewritable && <PassageTools passage={passage} />;

  return (
    <section aria-label={texts.slide(number)}>
      <SlideSheet
        slide={slide}
        number={number}
        figures={figures}
        around={(passage, content) => (
          <div className="passage">
            {content}
            {toolsFor(passage)}
          </div>
        )}
      />
      {written && <PassageField key={written.start} passage={written} />}
      {isTooMuch && <p className="notice">{texts.tooMuch}</p>}
      {notes && (
        <div className="slide-notes small">
          <span className="dim">{texts.notes}</span>
          <div className="passage">
            <div>
              <SlideNotes slide={slide} />
            </div>
            {toolsFor(notes)}
          </div>
        </div>
      )}
      {[...sources].map(([file, updatedAt]) => (
        <Source key={file} file={file} updatedAt={updatedAt} />
      ))}
    </section>
  );
}

export const SlideNotes = ({ slide }: { slide: Slide }) => (
  <SlideTexts nodes={slide.notes.flatMap(({ children }) => children.filter(isText))} />
);
