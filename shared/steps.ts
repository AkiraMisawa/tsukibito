/** The parts of a request, named by whoever works on it */
export type Steps = {
  names: string[];
  /** How many of them are done */
  done: number;
};

/** The step that the work is at. The last one if all are done */
export function currentStep({ names, done }: Steps): { name: string; number: number; count: number } {
  const count = names.length;
  const number = Math.min(done + 1, count);
  return { name: names[number - 1]!, number, count };
}
