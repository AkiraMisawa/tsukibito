import { ChatStore } from "./chatStore.ts";

export type GraphData = {
  csv: string;
  /** When the app read it from its address (ISO 8601). Not set if the AI wrote it */
  readAt?: string;
};

/** Keeps the data of graphs. The SDK cuts long results of tools. */
export class GraphStore extends ChatStore<GraphData> {}
