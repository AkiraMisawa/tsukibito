/** The parts of a request, named by whoever works on it */
export type Steps = {
  names: string[];
  /** How many of them are done */
  done: number;
};

export const areDone = ({ names, done }: Steps): boolean => done === names.length;

/**
 * Whether `next` says how far the work of `last` is, and isn't about something else. `hasSpoken` is
 * whether the user has said something in between.
 */
export function goesOnWith(last: Steps, next: Steps, hasSpoken: boolean): boolean {
  const isSame = last.names.join("\n") === next.names.join("\n");
  return areDone(last) ? isSame && areDone(next) : isSame || !hasSpoken;
}

/** The step that the work is at. The last one if all are done */
export function currentStep({ names, done }: Steps): { name: string; number: number; count: number } {
  const count = names.length;
  const number = Math.min(done + 1, count);
  return { name: names[number - 1]!, number, count };
}
