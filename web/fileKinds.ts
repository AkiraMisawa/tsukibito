/** What a file shows to whoever opens it */
export const FILE_KINDS = ["report", "table", "slides", "diagram", "page", "other"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export function fileKindOf(name: string): FileKind {
  if (/\.md$/i.test(name)) return "report";
  if (/\.([ct]sv|xlsx)$/i.test(name)) return "table";
  if (/\.html?$/i.test(name)) return "page";
  if (/\.diagram$/i.test(name)) return "diagram";
  if (/\.slides$/i.test(name)) return "slides";
  return "other";
}
