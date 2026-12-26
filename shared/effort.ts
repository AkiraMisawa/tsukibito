/** How much a model thinks before it replies, from the least to the most */
export const efforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export type Effort = (typeof efforts)[number];

/** The level closest to the wanted one that the model offers, or null for the model's own default */
export function closestEffort(wanted: Effort | null | undefined, offered: Effort[]): Effort | null {
  if (!wanted) return null;
  const distance = (effort: Effort) => Math.abs(efforts.indexOf(effort) - efforts.indexOf(wanted));
  return offered.toSorted((a, b) => distance(a) - distance(b))[0] ?? null;
}
