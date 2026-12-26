import { createContext, useContext } from "react";
import type { Expert } from "../shared/chat.ts";

/** An expert, or tsukibito if `id` is null */
export type Person = { id: string | null; name: string; shape?: number };

/** Finds an expert by its id, and tsukibito without one. */
export type People = (id?: string | null) => Person;

export const PeopleContext = createContext<People>(() => ({ id: null, name: "" }));

export function usePeople(): People {
  return useContext(PeopleContext);
}

export function meet(experts: Expert[], manager: string): People {
  const known = new Map(experts.map((expert) => [expert.id, expert]));
  return (id) => {
    if (!id) return { id: null, name: manager };
    // An expert that is gone still has its requests.
    const { name = id, face = 0 } = known.get(id) ?? {};
    return { id, name, shape: face };
  };
}
