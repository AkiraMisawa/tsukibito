import { createContext, useContext } from "react";
import type { ReadCells } from "./copying.ts";

type Select = (read: ReadCells) => void;

/** Gets what reads the cells that are selected in a page beside a conversation. null for all other pages */
export const PointContext = createContext<Select | null>(null);

/** Who hears of the cells that are selected: `own`, and the conversation that the page stands beside */
export function useSelect(own?: Select): Select | undefined {
  const point = useContext(PointContext);
  if (!own || !point) return own ?? point ?? undefined;
  return (read) => {
    own(read);
    point(read);
  };
}
