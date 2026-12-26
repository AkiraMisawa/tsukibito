import type { ChatEvent } from "../shared/chat.ts";
import type { Graph } from "../shared/graph.ts";
import type { GraphData } from "./graphStore.ts";

type StartedCall = {
  id: string;
  tool: string;
  /** Set for tools of an MCP server */
  server?: string;
  input: unknown;
};

/**
 * What the user sees of the tools that the model calls. Keeps track of the running calls of one
 * conversation. `readGraph` returns the data that draw_graph saved.
 */
export class ToolEvents {
  readonly #readGraph: (id: string) => GraphData | null;
  /** What the running calls of draw_graph asked for */
  readonly #graphs = new Map<string, Omit<Graph, "csv"> & { title: string }>();

  constructor(readGraph: (id: string) => GraphData | null) {
    this.#readGraph = readGraph;
  }

  started({ id, tool, server, input }: StartedCall): ChatEvent[] {
    const activity: ChatEvent = { type: "activity", activity: { tool, server } };
    if (server !== undefined) return [activity];
    if (tool === "draw_graph") this.#graphs.set(id, input as never);
    if (tool !== "ask_expert") return [activity];

    const { title = "", request } = input as { title?: string; request?: string };
    const message = { id, role: "request" as const, text: title, requestId: request };
    return [{ type: "message", message }, activity];
  }

  /** `log` is what the tool saved with the conversation: the id of the data if a graph was drawn. */
  finished(id: string, log?: string): ChatEvent[] {
    const done: ChatEvent = { type: "activity", activity: null };
    const asked = this.#graphs.get(id);
    this.#graphs.delete(id);
    if (!asked || log === undefined) return [done];

    const { title, ...options } = asked;
    // The first conversations with graphs have the data itself here.
    const graph = { ...options, ...(this.#readGraph(log) ?? { csv: log }) };
    return [{ type: "message", message: { id, role: "graph", text: title, graph } }, done];
  }
}
