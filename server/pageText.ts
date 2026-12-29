/** A part of a page as Chrome describes it to screen readers, by `Accessibility.getFullAXTree` */
export type AXNode = {
  nodeId: string;
  ignored: boolean;
  role?: { value?: string };
  name?: { value?: string };
  value?: { value?: string | number };
  properties?: { name: string; value: { value?: unknown } }[];
  childIds?: string[];
  backendDOMNodeId?: number;
};

/** What a user can operate. The text of a page has the number of each. */
const OPERABLE = new Set(
  "button checkbox colorwell combobox date datetime disclosuretriangle inputtime link listbox menuitem menuitemcheckbox menuitemradio option radio searchbox slider spinbutton switch tab textbox treeitem".split(" "),
);
/** Those that can hold others of their own */
const HOLDS_OTHERS = new Set(["treeitem", "listbox"]);
/** Parts whose name says something about what is in them */
const NAMED = new Set(
  "alertdialog dialog form grid group list menu menubar navigation radiogroup region table tablist tabpanel toolbar tree treegrid".split(" "),
);
/** States that are only worth a word when they are true */
const STATES = ["checked", "pressed", "selected", "expanded", "disabled", "invalid", "focused"];
const MOST_OPTIONS = 30;

/** Puts a page into words, with numbers for what can be operated. That takes far less than its HTML. */
export function describePage(nodes: AXNode[]): string {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const childrenOf = ({ childIds = [] }: AXNode) => childIds.flatMap((id) => byId.get(id) ?? []);
  const roleOf = ({ ignored, role }: AXNode) => (ignored ? "" : (role?.value ?? "").toLowerCase());
  const named = new Set(nodes.filter((node) => OPERABLE.has(roleOf(node))).map(nameOf));

  /** Everything in one line */
  function inline(node: AXNode): string {
    const role = roleOf(node);
    if (role === "statictext") return nameOf(node);
    if (role === "inlinetextbox") return "";
    if (OPERABLE.has(role)) return operable(node, role);
    if (role === "image" || role === "img") return nameOf(node) && `image "${nameOf(node)}"`;
    return inlineAll(childrenOf(node));
  }
  const inlineAll = (all: AXNode[]) => all.map(inline).filter(Boolean).join(" ");

  function operable(node: AXNode, role: string): string {
    const { value, properties = [], backendDOMNodeId } = node;
    const states = STATES.flatMap((state) => {
      const found = properties.find(({ name }) => name === state)?.value.value;
      if (state === "expanded" && found === false) return "closed";
      return found === undefined || String(found) === "false" ? [] : found === "mixed" ? "partly checked" : state;
    });
    const options = role === "combobox" ? optionsOf(node) : [];
    return [
      `[${backendDOMNodeId}] ${role}`,
      nameOf(node) && `"${nameOf(node)}"`,
      value?.value !== undefined && value.value !== "" && `= "${value.value}"`,
      states.length > 0 && `(${states.join(", ")})`,
      options.length > 0 && `of ${options.join(", ")}`,
    ].filter(Boolean).join(" ");
  }

  function optionsOf(node: AXNode): string[] {
    const names = all(node).filter((one) => roleOf(one) === "option").map((one) => `"${nameOf(one)}"`);
    return names.length > MOST_OPTIONS ? [...names.slice(0, MOST_OPTIONS), `${names.length - MOST_OPTIONS} more`] : names;
  }
  const all = (node: AXNode): AXNode[] => childrenOf(node).flatMap((child) => [child, ...all(child)]);

  function lines(node: AXNode): string[] {
    const role = roleOf(node);
    const inside = () => childrenOf(node).flatMap(lines);
    if (OPERABLE.has(role)) return [operable(node, role), ...(HOLDS_OTHERS.has(role) ? indent(inside()) : [])];
    switch (role) {
      case "heading": {
        const level = Number(node.properties?.find(({ name }) => name === "level")?.value.value ?? 1);
        return [`${"#".repeat(level)} ${inline(node)}`];
      }
      case "row":
        return [`| ${childrenOf(node).map(inline).join(" | ")} |`];
      case "paragraph":
        return [inline(node)];
      case "labeltext":
        // The field has it as its name.
        return inside().filter((line) => !named.has(line));
      case "listitem": {
        const [first = "", ...rest] = inside();
        return [`- ${first}`, ...indent(rest)];
      }
      case "statictext":
      case "image":
      case "img":
        return [inline(node)];
      case "listmarker":
      case "inlinetextbox":
        return [];
    }
    if (NAMED.has(role) && nameOf(node)) return [`${role} "${nameOf(node)}":`, ...indent(inside())];
    return inside();
  }

  return nodes[0] ? lines(nodes[0]).filter((line) => line.trim()).join("\n") : "";
}

const nameOf = ({ name }: AXNode) => (name?.value ?? "").replace(/\s+/g, " ").trim();
const indent = (lines: string[]) => lines.map((line) => `  ${line}`);
