import type { ChatEvent } from "../shared/chat.ts";
import type { Graph } from "../shared/graph.ts";
import { nameOf, type SavedFile } from "../shared/projects.ts";
import type { GraphData } from "./graphStore.ts";

type StartedCall = {
  id: string;
  tool: string;
  /** Set for tools of an MCP server */
  server?: string;
  input: unknown;
};

const WRITING = new Set([
  ...["create", "edit", "apply_patch", "bash", "powershell"],
  ...["open_repository", "update_copy", "propose_change"],
]);

/**
 * What the user sees of the tools that the model calls. Keeps track of the running calls of one
 * conversation. `readGraph` returns the data that draw_graph saved.
 */
export class ToolEvents {
  readonly #readGraph: (id: string) => GraphData | null;
  /** What the running calls of draw_graph asked for */
  readonly #graphs = new Map<string, Omit<Graph, "csv"> & { title: string }>();
  /** The running calls of propose_change */
  readonly #changes = new Set<string>();
  /** The running calls of open_repository and ask_for_access */
  readonly #openings = new Set<string>();
  /** The running calls of start_web_app and use_browser */
  readonly #starts = new Set<string>();
  /** The running calls of show_trials */
  readonly #trials = new Set<string>();
  /** The running calls of save_to_project and save_result */
  readonly #savings = new Set<string>();
  /** The running calls of manage_tasks */
  readonly #tasks = new Set<string>();
  /** The running calls of operate_app */
  readonly #operations = new Set<string>();
  /** The running calls of show_beside */
  readonly #showings = new Set<string>();
  /** The running calls that say how far the work is, and whether they do so beside those that do it */
  readonly #progress = new Map<string, { isBeside: boolean }>();
  /** The running calls that name what has to hold */
  readonly #conditions = new Set<string>();
  /** The running calls that can change files in the copies of repositories, or what these are compared with */
  readonly #writing = new Set<string>();

  constructor(readGraph: (id: string) => GraphData | null) {
    this.#readGraph = readGraph;
  }

  started({ id, tool, server, input }: StartedCall): ChatEvent[] {
    const activity: ChatEvent = { type: "activity", activity: { tool, server, file: server ? undefined : fileOf(tool, input) } };
    if (server !== undefined) return [activity];
    if (WRITING.has(tool)) this.#writing.add(id);
    if (tool === "show_steps") {
      this.#progress.set(id, { isBeside: true });
      return [];
    }
    // Other tools can run beside it.
    if (tool === "name_conditions") {
      this.#conditions.add(id);
      return [];
    }
    if (tool === "finish_request") this.#progress.set(id, { isBeside: false });
    if (tool === "draw_graph") this.#graphs.set(id, input as never);
    if (tool === "propose_change") this.#changes.add(id);
    if (tool === "open_repository" || tool === "ask_for_access") this.#openings.add(id);
    if (tool === "start_web_app" || tool === "use_browser") this.#starts.add(id);
    if (tool === "show_trials") this.#trials.add(id);
    if (tool === "save_to_project" || tool === "save_result") this.#savings.add(id);
    if (tool === "manage_tasks") this.#tasks.add(id);
    if (tool === "operate_app") this.#operations.add(id);
    if (tool === "show_beside") this.#showings.add(id);
    if (tool !== "ask_expert" && tool !== "start_request") return [activity];

    const { title = "", message: order, request } = input as { title?: string; message?: string; request?: string };
    const message = { id, role: "request" as const, text: title, requestId: request, order };
    return [{ type: "message", message }, activity];
  }

  /**
   * `log` is what the tool saved with the conversation: the id of the data if a graph was drawn, or
   * what was published, which result it is in the project, the steps of the work, the id of
   * what has to hold before it is done, what has changed about tasks or the app, or what is shown of it.
   */
  finished(id: string, log?: string): ChatEvent[] {
    if (this.#conditions.delete(id)) {
      return log === undefined ? [] : [{ type: "message", message: { id: log, role: "conditions", text: "" } }];
    }
    const done: ChatEvent = { type: "activity", activity: null, ...(this.#writing.delete(id) && { wrote: true }) };
    const progress = this.#progress.get(id);
    if (progress) {
      this.#progress.delete(id);
      const steps: ChatEvent[] = log === undefined ? [] : [{ type: "steps", id, steps: JSON.parse(log) }];
      return progress.isBeside ? steps : [...steps, done];
    }
    const asked = this.#graphs.get(id);
    this.#graphs.delete(id);
    if (this.#changes.delete(id) && log !== undefined) {
      const { title, change } = JSON.parse(log);
      return [{ type: "message", message: { id, role: "change", text: title, change } }, done];
    }
    if (this.#openings.delete(id) && log !== undefined) {
      const { access } = JSON.parse(log);
      return [{ type: "message", message: { id, role: "access", text: "", access } }, done];
    }
    if (this.#starts.delete(id) && log !== undefined) {
      const { webApp, site } = JSON.parse(log);
      return [{ type: "message", message: { id, role: webApp ? "webApp" : "site", text: webApp ?? site } }, done];
    }
    if (this.#trials.delete(id) && log !== undefined) {
      const { trials } = JSON.parse(log);
      return [{ type: "message", message: { id, role: "trials", text: "", trials } }, done];
    }
    if (this.#savings.delete(id) && log !== undefined) {
      const saved: SavedFile = JSON.parse(log);
      return [{ type: "message", message: { id, role: "file", text: nameOf(saved.file), saved } }, done];
    }
    if (this.#tasks.delete(id) && log !== undefined) {
      return [{ type: "message", message: { id, role: "tasks", text: "", edits: JSON.parse(log) } }, done];
    }
    if (this.#operations.delete(id) && log !== undefined) {
      return [{ type: "message", message: { id, role: "operations", text: "", ...JSON.parse(log) } }, done];
    }
    if (this.#showings.delete(id) && log !== undefined) {
      return [{ type: "message", message: { id, role: "shown", text: "", shown: JSON.parse(log) } }, done];
    }
    if (!asked || log === undefined) return [done];

    const { title, ...options } = asked;
    // The first conversations with graphs have the data itself here.
    const graph = { ...options, ...(this.#readGraph(log) ?? { csv: log }) };
    return [{ type: "message", message: { id, role: "graph", text: title, graph } }, done];
  }
}

/** The file that a tool writes. undefined if there are several, or none */
function fileOf(tool: string, input: unknown): string | undefined {
  if (tool === "apply_patch") {
    const patch = typeof input === "string" ? input : (input as { patch: string }).patch;
    const [file, ...others] = patch.matchAll(/^\*{3} (?:Add|Update|Delete) File: (.+)$/gm);
    return others.length === 0 ? file?.[1]!.trim() : undefined;
  }
  if (tool !== "create" && tool !== "edit") return undefined;
  // Copilot and Claude name it differently.
  const { path, file_path } = input as { path?: string; file_path?: string };
  return path ?? file_path;
}
