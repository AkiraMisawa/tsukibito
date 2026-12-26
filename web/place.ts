import { useEffect, useState } from "react";

const PAGES = ["requests", "triggers", "usage", "settings", "new-expert", "new-trigger"] as const;
const EXPERT_TABS = ["requests", "triggers", "knowledge", "settings"] as const;

export type ExpertTab = (typeof EXPERT_TABS)[number] | "talk";

/** What the page shows. It is the part of the URL after # */
export type Place =
  | { kind: "home" }
  | { kind: (typeof PAGES)[number] }
  /** `file` is the open one of what the expert knows */
  | { kind: "expert"; id: string; tab: ExpertTab; file?: string }
  | { kind: "chat"; id: string };

const EXPERT = "expert";

export const homeLink = "#";
export const pageLink = (page: (typeof PAGES)[number]) => `#${page}`;
export const chatLink = (id: string) => `#${id}`;

/** Without a tab, a new request to the expert */
export function expertLink(id: string, tab: ExpertTab = "talk", file?: string): string {
  const parts = [id, ...(tab === "talk" ? [] : [tab]), ...(file ? [file] : [])];
  return `#${[EXPERT, ...parts.map(encodeURIComponent)].join("/")}`;
}

function readPlace(): Place {
  const hash = location.hash.slice(1);
  if (!hash) return { kind: "home" };
  const page = PAGES.find((page) => page === hash);
  if (page) return { kind: page };
  const [kind, ...parts] = hash.split("/");
  if (kind !== EXPERT) return { kind: "chat", id: hash };
  const [id = "", tab, file] = parts.map(decodeURIComponent);
  return { kind: "expert", id, tab: EXPERT_TABS.find((each) => each === tab) ?? "talk", file };
}

export function usePlace(): Place {
  const [place, setPlace] = useState(readPlace);
  useEffect(() => {
    const onHashChange = () => setPlace(readPlace());
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);
  return place;
}
