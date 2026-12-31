import { createContext, useContext, type ReactNode } from "react";
import type { Place } from "./place.ts";

/** Draws what stands around a page beside a conversation. `title` is what its own page calls it, once that is known */
export type Frame = (title: string | undefined, page: ReactNode) => ReactNode;

/** Draws a page of the app for beside a conversation, with what the app has loaded */
export const PageContext = createContext<(place: Place, frame: Frame) => ReactNode>(() => null);

/** Goes somewhere from a page that stands beside a conversation. null in all others, which have the window */
export const GoContext = createContext<((link: string) => void) | null>(null);

const goInWindow = (link: string) => {
  location.hash = link;
};

/** Goes to a link of the app where the page is: in the window, or beside a conversation */
export const useGo = () => useContext(GoContext) ?? goInWindow;
