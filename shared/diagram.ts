// A diagram of a system. An expert writes what is in it as a short text, and the app draws it as the user wants to see it.
import type { SavedFile } from "./projects.ts";

export type DiagramPart = {
  id: string;
  name: string;
  /** How many there are of it, if several do the same */
  many?: number;
  /** What it does. May be empty */
  note: string;
  /** What it is made with. May be empty */
  tech: string;
  /** The address of a chart, as a report has it */
  chart?: string;
  /** Which line of the text it is, from 1 on */
  line: number;
};

export type DiagramStage = {
  name: string;
  /** Whether its parts are not of the system itself, such as the people who use it */
  outside: boolean;
  parts: DiagramPart[];
  line: number;
};

export type DiagramArrow = {
  /** Ids of parts */
  from: string[];
  to: string[];
  /** What goes along. May be empty */
  says: string;
  line: number;
};

export type Diagram = {
  title: string;
  stages: DiagramStage[];
  arrows: DiagramArrow[];
  /** The ids along the way that matters most */
  main: string[];
};

/** Why a line can't be drawn */
export type DiagramProblem = {
  /** Its number, from 1 on */
  line: number;
  text: string;
  /** `detail` is the id of a part, if it is about one */
  reason: "unclear" | "unknown-part" | "same-part" | "no-stage" | "own-arrow";
  detail?: string;
};

export const colourings = ["none", "main", "stage"] as const;
export const directions = ["fit", "right", "down"] as const;
export const textSizes = ["small", "medium", "large"] as const;

/** How a diagram is drawn. None of it changes what is in it */
export type DiagramLook = {
  notes: boolean;
  tech: boolean;
  charts: boolean;
  colours: (typeof colourings)[number];
  direction: (typeof directions)[number];
  size: (typeof textSizes)[number];
};

/** What a diagram is for: one's own work, or to show it to others */
export const diagramUses = ["work", "show"] as const;
export type DiagramUse = (typeof diagramUses)[number];

/** What the user has chosen for one diagram. Each look has only what differs from the usual one */
export type ChosenLook = { use: DiagramUse } & Partial<Record<DiagramUse, Partial<DiagramLook>>>;

/** What they have just chosen. Without `use`, it is for the look that they see */
export type LookChange = { use?: DiagramUse } & Partial<DiagramLook>;

/** How diagrams are to look for which the user chooses nothing else, where that is not as usual */
export type LookWishes = Partial<Record<DiagramUse, Partial<DiagramLook>>>;

/** What a small model has changed as the user wanted. All of it can be undone at once */
export type Correction = {
  /** What that was, in the language of the user */
  said: string;
  tokens: number;
  files: SavedFile[];
  /** `before` is null if the user had chosen nothing yet */
  looks: { file: string; before: ChosenLook | null; after: ChosenLook }[];
  /** How the user wants diagrams to look from now on, if they have said so. The settings don't have it yet */
  always?: LookWishes;
};

export type Looks = Record<DiagramUse, DiagramLook>;

/** How diagrams look until the user wants something else in the settings */
export const usualLooks: Looks = {
  work: { notes: true, tech: true, charts: false, colours: "none", direction: "fit", size: "medium" },
  show: { notes: true, tech: false, charts: true, colours: "main", direction: "fit", size: "medium" },
};

export const isDiagram = (file: string) => /\.diagram$/i.test(file);

/** Reads a diagram. A line that can't be drawn is left out, with the reason. */
export function readDiagram(text: string): { diagram: Diagram; problems: DiagramProblem[] } {
  const diagram: Diagram = { title: "", stages: [], arrows: [], main: [] };
  const parts = new Map<string, DiagramPart>();
  const problems: DiagramProblem[] = [];
  // Arrows can name parts that come later.
  const later: (() => void)[] = [];

  text.split(/\r?\n/).forEach((written, index) => {
    const line = written.trim();
    if (!line) return;
    const refuse = (reason: DiagramProblem["reason"], detail?: string) =>
      problems.push({ line: index + 1, text: line, reason, ...(detail !== undefined && { detail }) });
    const known = (ids: string[]) =>
      ids.filter((id) => {
        if (!parts.has(id)) refuse("unknown-part", id);
        return parts.has(id);
      });

    const [, title] = /^#+\s+(.*)$/.exec(line) ?? [];
    if (title !== undefined) {
      if (diagram.title) refuse("unclear");
      else diagram.title = title;
      return;
    }

    const [, from, to] = /^(\S.*?)\s*->\s*([^|]*[^|\s])/.exec(line) ?? [];
    if (from && to) {
      const says = afterBar(line)[0] ?? "";
      later.push(() => {
        const arrow = { from: known(idsIn(from)), to: known(idsIn(to)), says, line: index + 1 };
        if (arrow.from.some((id) => arrow.to.includes(id))) refuse("own-arrow", arrow.from.find((id) => arrow.to.includes(id)));
        else if (arrow.from.length > 0 && arrow.to.length > 0) diagram.arrows.push(arrow);
      });
      return;
    }
    if (/(^|\s)->(\s|$)/.test(line.split("|")[0]!)) return refuse("unclear");

    // A part could be called like one of these words, but it stands further in.
    const isIndented = /^\s/.test(written);
    const [, word, rest = ""] = /^(\S+)\s*(.*)$/.exec(line)!;
    if (!isIndented && word === "stage" && rest) {
      const name = rest.replace(/,\s*outside$/i, "");
      diagram.stages.push({ name, outside: name !== rest, parts: [], line: index + 1 });
      return;
    }
    if (!isIndented && word === "main" && rest) {
      later.push(() => (diagram.main = known(idsIn(rest))));
      return;
    }
    if (!isIndented && word === "chart") {
      const [, id, address] = /^(\S+)\s+(\S.*)$/.exec(rest) ?? [];
      if (!id) refuse("unclear");
      else later.push(() => known([id]).forEach((id) => (parts.get(id)!.chart = address)));
      return;
    }

    if (!rest || rest.startsWith("|")) return refuse("unclear");
    const stage = diagram.stages.at(-1);
    if (!stage) return refuse("no-stage", word);
    if (parts.has(word!)) return refuse("same-part", word);
    const [note = "", tech = ""] = afterBar(rest);
    const named = rest.split("|")[0]!.trim();
    const [, name, many] = /^(.*\S)\s+x(\d+)$/.exec(named) ?? [];
    const part = { id: word!, name: name ?? named, ...(many && { many: Number(many) }), note, tech, line: index + 1 };
    parts.set(part.id, part);
    stage.parts.push(part);
  });
  for (const read of later) read();
  // An empty one would only take room.
  diagram.stages = diagram.stages.filter(({ parts }) => parts.length > 0);
  return { diagram, problems: problems.sort((a, b) => a.line - b.line) };
}

/** What stands between the bars of a line, without what comes before the first one */
const afterBar = (line: string) => line.split("|").slice(1).map((each) => each.trim());

const idsIn = (text: string) => [...new Set(text.split(/[\s,]+/).filter(Boolean))];

export function changeLook(chosen: ChosenLook | undefined, { use = chosen?.use ?? "work", ...change }: LookChange): ChosenLook {
  return { ...chosen, use, ...(Object.keys(change).length > 0 && { [use]: { ...chosen?.[use], ...change } }) };
}

/** How a diagram is to be drawn. `looks` is what the user wants for those for which they have chosen nothing */
export const lookOf = (chosen: ChosenLook | undefined, looks: Looks): DiagramLook => {
  const use = chosen?.use ?? "work";
  return { ...looks[use], ...chosen?.[use] };
};

/** What the user has chosen for a diagram, in the look that they see, that others don't have */
export function ownChoices(chosen: ChosenLook | undefined, looks: Looks): Partial<DiagramLook> {
  const use = chosen?.use ?? "work";
  const usual = looks[use];
  return Object.fromEntries(Object.entries(chosen?.[use] ?? {}).filter(([kind, value]) => usual[kind as keyof DiagramLook] !== value));
}
