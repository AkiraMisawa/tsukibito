/** What decides where the lines of a text field break */
const LOOKS = ["font", "letterSpacing", "wordSpacing", "lineHeight", "textIndent", "tabSize", "padding"] as const;

/** The top of the row that the character at `index` is in. Rows are what the user sees, also where a long line breaks. */
function topOfRow(area: HTMLTextAreaElement, index: number): number {
  const copy = document.createElement("div");
  const style = getComputedStyle(area);
  for (const name of LOOKS) copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: "absolute",
    visibility: "hidden",
    boxSizing: "border-box",
    width: `${area.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  const rest = document.createElement("span");
  // An empty one would have no place.
  rest.textContent = area.value.slice(index) || "\u200b";
  copy.append(area.value.slice(0, index), rest);
  document.body.append(copy);
  const { offsetTop } = rest;
  copy.remove();
  return offsetTop;
}

/** Whether the cursor can't go further up, or down, within the text. A selection is none. */
export function isAtEdge(area: HTMLTextAreaElement, edge: "first" | "last"): boolean {
  const { value, selectionStart, selectionEnd } = area;
  if (selectionStart !== selectionEnd) return false;
  return topOfRow(area, selectionStart) === topOfRow(area, edge === "first" ? 0 : value.length);
}

export const hasOneRow = (area: HTMLTextAreaElement) => topOfRow(area, 0) === topOfRow(area, area.value.length);
