import type { PhrasingContent } from "mdast";

/** Some text that looks the same throughout. A line break is "\n" */
export type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  struck?: boolean;
  code?: boolean;
  /** Whether it stands above the line, as the number of a note does */
  raised?: boolean;
  /** An address on the web */
  link?: string;
};

/** The text of a passage in pieces that look the same */
export function runsOf(nodes: PhrasingContent[], look: Omit<Run, "text"> = {}): Run[] {
  return nodes.flatMap((node): Run[] => {
    switch (node.type) {
      case "text":
        return [{ ...look, text: joinLines(node.value) }];
      case "html":
        return [{ ...look, text: node.value }];
      case "inlineCode":
        return [{ ...look, text: node.value, code: true }];
      case "break":
        return [{ ...look, text: "\n" }];
      case "strong":
        return runsOf(node.children, { ...look, bold: true });
      case "emphasis":
        return runsOf(node.children, { ...look, italic: true });
      case "delete":
        return runsOf(node.children, { ...look, struck: true });
      case "footnoteReference":
        return [{ ...look, text: node.label!, raised: true }];
      case "link":
        // Between files of a project, a link leads nowhere outside of the app.
        return runsOf(node.children, isLink(node.url) ? { ...look, link: node.url } : look);
      case "image":
        return [{ ...look, text: node.alt || node.url, ...(isLink(node.url) && { link: node.url }) }];
      // `readMarkdown` has put links and pictures in their place.
      case "linkReference":
      case "imageReference":
        return [];
    }
  });
}

export const plainText = (nodes: PhrasingContent[]) => runsOf(nodes).map(({ text }) => text).join("");

/** Stands before an item of a list that is done or yet to do. Empty for all others */
export const markOf = (checked: boolean | null | undefined) => (checked == null ? "" : checked ? "\u2611 " : "\u2610 ");

const isLink = (address: string) => /^(?:https?|mailto):/i.test(address);

/** Where a line of Markdown ends, its paragraph goes on. Between words in Japanese, there is no space. */
const joinLines = (text: string) =>
  text.replace(/(.)?[ \t]*\n[ \t]*/gu, (_, before = "") => before + (/[\u3000-\u9FFF\uFF00-\uFFEF]/.test(before) ? "" : " "));
