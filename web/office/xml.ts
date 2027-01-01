// Reads and changes the parts of a file that Office has written, in the browser
import { parse } from "./file.ts";

/** Writes XML into an element, before one of its children or at the end. `names` declares the names that it uses */
export function graft(parent: Element, xml: string, names: string, before: Node | null = null): void {
  const { documentElement } = parse(`<grafted ${names}>${xml}</grafted>`);
  for (const node of [...documentElement.childNodes]) parent.insertBefore(parent.ownerDocument.importNode(node, true), before);
}

export const toXml = (node: Node): string => new XMLSerializer().serializeToString(node);
