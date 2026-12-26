import { useEffect, useState } from "react";

/** What the page shows. It is the part of the URL after # */
export type Place =
  | { kind: "home" }
  | { kind: "settings" }
  | { kind: "usage" }
  | { kind: "triggers" }
  | { kind: "new-expert" }
  | { kind: "expert"; id: string }
  | { kind: "chat"; id: string };

const EXPERT = "expert/";

export const expertLink = (id: string) => `#${EXPERT}${encodeURIComponent(id)}`;
export const chatLink = (id: string) => `#${id}`;
export const newExpertLink = "#new-expert";
export const settingsLink = "#settings";
export const usageLink = "#usage";
export const triggersLink = "#triggers";

function readPlace(): Place {
  const hash = location.hash.slice(1);
  if (!hash) return { kind: "home" };
  if (hash === "settings") return { kind: "settings" };
  if (hash === "usage" || hash === "triggers") return { kind: hash };
  if (hash === "new-expert") return { kind: "new-expert" };
  if (hash.startsWith(EXPERT)) {
    return { kind: "expert", id: decodeURIComponent(hash.slice(EXPERT.length)) };
  }
  return { kind: "chat", id: hash };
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
