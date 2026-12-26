import { createContext, useContext } from "react";
import type { Expert } from "../shared/chat.ts";
import { chooseFaces } from "./Face.tsx";

/** An expert, or tsukibito if `id` is null */
export type Person = { id: string | null; name: string; shape?: number };

/** Finds an expert by its id, and tsukibito without one. */
export type People = (id?: string | null) => Person;

export const PeopleContext = createContext<People>(() => ({ id: null, name: "" }));

export function usePeople(): People {
  return useContext(PeopleContext);
}

export function meet(experts: Expert[], manager: string): People {
  const faces = chooseFaces(experts);
  const names = new Map(experts.map(({ id, name }) => [id, name]));
  return (id) =>
    // An expert that is gone still has its requests.
    id ? { id, name: names.get(id) ?? id, shape: faces.get(id) ?? 0 } : { id: null, name: manager };
}
