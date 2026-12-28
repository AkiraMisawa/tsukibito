import { createContext } from "react";
import type { ExtraProps } from "react-markdown";
import { toFigure } from "../shared/figures.ts";
import type { ReadCells } from "./copying.ts";

type Element = NonNullable<ExtraProps["node"]>;
type Root = { children: (Element["children"][number] | { type: "doctype" })[] };

type Shown = {
  project: string;
  /** The report */
  file: string;
  /** For an earlier version of the report, when that was written */
  at: string | null;
  /** Changes when there is something new to read */
  stamp: string;
  onSelect: (read: ReadCells) => void;
};

/** Set where the tables and charts of a report are drawn. Elsewhere they are links */
export const FigureContext = createContext<Shown | null>(null);

/** For rehype. Takes the figures of a report out of the paragraphs that hold nothing else, where no table could be. */
export function liftFigures(file: string) {
  return () => (root: Root) => {
    root.children = root.children.map((node) => {
      if (node.type !== "element" || node.tagName !== "p" || node.children.length !== 1) return node;
      const [picture] = node.children;
      if (picture!.type !== "element" || picture!.tagName !== "img") return node;
      if (!toFigure(String(picture!.properties.src), file)) return node;
      return { ...node, tagName: "figure", properties: picture!.properties, children: [] };
    });
  };
}
