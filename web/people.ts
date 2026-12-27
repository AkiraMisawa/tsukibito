import { createContext, useContext } from "react";
import type { Expert, ExpertRequest } from "../shared/chat.ts";
import type { Shape } from "./Face.tsx";

/** The id of the review agent. No expert can have it, because theirs name folders */
export const REVIEWER = "@reviewer";

/** An expert or the review agent, or tsukibito if `id` is null */
export type Person = { id: string | null; name: string; shape?: Shape };

/** Finds an expert or the review agent by its id, and tsukibito without one. */
export type People = (id?: string | null) => Person;

export const PeopleContext = createContext<People>(() => ({ id: null, name: "" }));

export function usePeople(): People {
  return useContext(PeopleContext);
}

/** The id of who works on a request */
export function workerOn(request: ExpertRequest | undefined): string | null {
  return request?.review ? REVIEWER : (request?.expert ?? null);
}

export function meet(experts: Expert[], manager: string, reviewer: string): People {
  const known = new Map(experts.map((expert) => [expert.id, expert]));
  return (id) => {
    if (!id) return { id: null, name: manager };
    if (id === REVIEWER) return { id, name: reviewer, shape: "reviewer" };
    // An expert that is gone still has its requests.
    const { name = id, face = 0 } = known.get(id) ?? {};
    return { id, name, shape: face };
  };
}
