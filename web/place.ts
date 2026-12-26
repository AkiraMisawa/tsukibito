import { useEffect, useState } from "react";

/** 画面に出しているもの。URLの#の後ろで表す */
export type Place =
  | { kind: "home" }
  | { kind: "new-expert" }
  | { kind: "expert"; id: string }
  | { kind: "chat"; id: string };

const EXPERT = "expert/";

export const expertLink = (id: string) => `#${EXPERT}${encodeURIComponent(id)}`;
export const chatLink = (id: string) => `#${id}`;
export const newExpertLink = "#new-expert";

function readPlace(): Place {
  const hash = location.hash.slice(1);
  if (!hash) return { kind: "home" };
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
