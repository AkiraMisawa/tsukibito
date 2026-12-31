import { useContext, useMemo, useRef, useState } from "react";
import {
  changeLook,
  diagramUses,
  lookOf,
  readDiagram,
  type ChosenLook,
  type LookChange,
} from "../shared/diagram.ts";
import { DrawnDiagram, type Pointable } from "./DiagramDrawing.tsx";
import { FigureContext } from "./figures.ts";
import { useTexts } from "./language.ts";
import { LookChoices } from "./LookChoices.tsx";
import { useLooks } from "./looks.ts";
import { OwnLook, type OtherLook } from "./OwnLook.tsx";
import { usePartCharts } from "./partCharts.ts";

/** A part, an arrow or a stage: its line in the text, and what the user calls it */
export type Thing = { text: string; name: string };

/** What the user says something about */
export type Pointing = {
  /** The lines of what they have pointed at so far */
  lines: string[];
  /** `goesOn` is whether they are likely to write next */
  add: (things: Thing[], goesOn: boolean) => void;
  takeOut: (line: string) => void;
};

/** Keeps how the user wants to see a diagram */
export type LookKeeping = {
  /** Ends when `look` has it */
  save: (change: LookChange) => Promise<void>;
  /** The other diagrams of the project */
  others: OtherLook[];
  onError: (error: unknown) => void;
};

type Props = {
  text: string;
  /** For the picture of it */
  title: string;
  /** What the user has chosen for it earlier */
  look?: ChosenLook;
  /** Not set if what they choose can't be kept */
  keeping?: LookKeeping;
  /** Not set where they can't say anything about it */
  pointing?: Pointing;
  /** Whether it stands in a report. Then it has the look for others, and nothing to choose */
  inReport?: boolean;
};

const MAX_PROBLEMS = 5;
/** The width in pixels of a diagram in a report. On paper, nobody could read a wider one */
export const WIDTH_IN_REPORT = 720;

/** A diagram, drawn as the user wants to see it, with what they can choose above it */
export default function DiagramView({ text, title, look: known, keeping, pointing, inReport }: Props) {
  const texts = useTexts().project.diagram;
  /** What the user has chosen here, until it is kept. Then it can also change elsewhere, such as by talk. */
  const [unkept, setUnkept] = useState<ChosenLook | null>(null);
  const newest = useRef<ChosenLook>(null);
  const chosen = inReport ? lookInReport(known) : (unkept ?? known);
  // Outside of the project's files, nobody knows which file a chart is of.
  const hasCharts = useContext(FigureContext) !== null;
  const wanted = lookOf(chosen, useLooks().looks);
  const look = { ...wanted, charts: wanted.charts && hasCharts };
  const { diagram, problems } = useMemo(() => readDiagram(text), [text]);
  const parts = diagram.stages.flatMap(({ parts }) => parts);
  const { charts, failures } = usePartCharts(parts.flatMap(({ chart }) => chart ?? []));

  async function change(change: LookChange) {
    const next = changeLook(chosen, change);
    newest.current = next;
    setUnkept(next);
    if (!keeping) return;
    await keeping.save(change);
    // They may have chosen something else meanwhile.
    if (newest.current === next) setUnkept(null);
  }

  const lines = text.split(/\r?\n/);
  const names = new Map(parts.map(({ id, name }) => [id, name]));
  const nameIt = (ids: string[]) => ids.map((id) => names.get(id)!).join(", ");
  const lineOf = ({ line }: { line: number }) => lines[line - 1]!.trim();
  const toThing = (thing: Pointable): Thing => ({
    text: lineOf(thing),
    name: "says" in thing ? thing.says || `${nameIt(thing.from)} → ${nameIt(thing.to)}` : thing.name,
  });

  const pointer = pointing && {
    isPointed: (thing: Pointable) => pointing.lines.includes(lineOf(thing)),
    onPoint: (things: Pointable[], goesOn: boolean) => {
      const [first, ...others] = things.map(toThing);
      if (others.length === 0 && pointing.lines.includes(first!.text)) pointing.takeOut(first!.text);
      else pointing.add([first!, ...others], goesOn);
    },
    nameOf: (thing: Pointable) => ("parts" in thing ? texts.stage(thing.name) : toThing(thing).name),
  };

  const hidden = [
    ...(parts.length === 0 ? [texts.empty] : []),
    ...problems.map(({ line, reason, detail = "", text }) => texts.leftOut(line, texts.reasons[reason](detail), text)),
    ...failures,
  ];
  /** What none of the parts has needs no choice. */
  const kinds = (["notes", "tech", "charts"] as const).filter((kind) =>
    parts.some(({ note, tech, chart }) => ({ notes: note, tech, charts: hasCharts && chart })[kind]),
  );

  return (
    <>
      {!inReport && (
        <div className="diagram-choices">
          <div className="tabs" role="group" aria-label={texts.use}>
            {diagramUses.map((use) => (
              <button key={use} type="button" aria-pressed={use === (chosen?.use ?? "work")} onClick={() => void change({ use })}>
                {texts.uses[use]}
              </button>
            ))}
          </div>
          <LookChoices look={look} kinds={kinds} onChange={(choice) => void change(choice)} />
        </div>
      )}
      {keeping && <OwnLook chosen={chosen} others={keeping.others} onError={keeping.onError} />}
      {parts.length > 0 && (
        <DrawnDiagram
          diagram={diagram}
          look={look}
          title={title}
          charts={charts}
          isTitled={!inReport}
          widest={inReport ? WIDTH_IN_REPORT : undefined}
          pointer={pointer}
        />
      )}
      {parts.length > 0 && pointing && (
        <p className="diagram-hint dim small">
          {texts.press} <span>{texts.pull}</span>
        </p>
      )}
      {hidden.length > 0 && (
        <ul className="notice">
          {hidden.slice(0, MAX_PROBLEMS).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
          {hidden.length > MAX_PROBLEMS && <li>{texts.more(hidden.length - MAX_PROBLEMS)}</li>}
        </ul>
      )}
    </>
  );
}

/** A report is for others. */
export const lookInReport = (chosen: ChosenLook | undefined): ChosenLook => ({ ...chosen, use: "show" });
