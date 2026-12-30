// The boundary to what runs the conversations. Everything outside of an engine's own folder uses
// only what is described here, so that the app works the same with every engine.
import type { ZodObject } from "zod";
import type {
  ChatEvent,
  ChatState,
  ChatSummary,
  Message,
  Models,
  RequestOrigin,
} from "../shared/chat.ts";
import type { Effort } from "../shared/effort.ts";
import type { ShownFile } from "./attachments.ts";
import type { Config } from "./config.ts";
import type { GraphData } from "./graphStore.ts";
import type { Action, Verdict } from "./permissions.ts";
import type { Workspace } from "./sandbox.ts";

/** Talks to models, runs their tools and keeps the conversations. */
export interface Engine {
  start(): Promise<void>;
  stop(): Promise<void>;
  models(): Promise<Models>;
  /** The id for a new conversation, which is created only when it is needed */
  newId(model: string): string;
  create(id: string, role: Role, model: string): Promise<Session>;
  /** Continues a conversation. Returns undefined if it doesn't exist. */
  resume(id: string, role: Role): Promise<Session | undefined>;
  /** Conversations without any message are left out. */
  chats(): Promise<ChatSummary[]>;
  /** The messages of a conversation, without opening it. The data of graphs takes longer to read */
  read(id: string, options?: { graphs: boolean }): Promise<Message[]>;
  /** Deletes a closed conversation for good, including what is saved. */
  delete(id: string): Promise<void>;
  /**
   * Asks a model one thing outside of any conversation, without tools. Nothing of it stays. Throws
   * if there is no answer.
   */
  ask(prompt: Prompt): Promise<Answer>;
}

export type Prompt = {
  model: string;
  effort: Effort | null;
  instructions: string;
  text: string;
  /** Gives up when this is aborted */
  signal: AbortSignal;
};

export type Answer = { text: string; used: Extract<ChatEvent, { type: "used" }>[] };

/** Takes the answer out of what an engine reports about it. Throws the reason if it has failed. */
export function toAnswer(events: ChatEvent[]): Answer {
  const failure = events.find((event) => event.type === "failed");
  if (failure) throw new Error(failure.error);
  const texts = events.flatMap((event) =>
    event.type === "message" && event.message.role === "assistant" ? event.message.text : [],
  );
  if (texts.length === 0) throw new Error("There was no answer");
  return { text: texts.join("\n"), used: events.filter((event) => event.type === "used") };
}

/** What an engine needs from the app */
export type EngineHooks = {
  /**
   * Called before the model uses any tool that is not ours. Can wait for the user. An engine that
   * writes long results of tools to files lets the model read those without calling it. `givenUp`
   * says that the agent waits for the verdict no longer.
   */
  review(chatId: string, action: Action, givenUp: AbortSignal): Promise<Verdict>;
  /**
   * Called with the body of every request to a model, right before it leaves this computer. Returns
   * it without the secrets. `chatId` is null if the engine doesn't know the conversation.
   */
  hide(chatId: string | null, request: string): Promise<string>;
  /** Called when the model gets a file that `review` doesn't hear of. */
  noteRead(chatId: string, path: string): void;
  /** Returns the data that draw_graph saved. */
  readGraph(chatId: string, graphId: string): GraphData | null;
  /**
   * Called when a command in the sandbox has ended, before the model gets its output. Returns what
   * to tell the model with it, or null.
   */
  afterCommand(chatId: string, run: CommandRun): Promise<string | null>;
  /**
   * Called instead when the sandbox has stopped a command and the SDK asks to run it outside at once.
   * Returns what to tell the model if it can run the command again inside, and otherwise null.
   */
  stopped(chatId: string, command: string): Promise<string | null>;
  /**
   * Called when an agent that runs commands is about to end its reply, once for each. Returns what it
   * still has to do, or null. It then goes on with the same reply.
   */
  ending(chatId: string): Promise<string | null>;
  /**
   * Called before a command runs. Whether it leaves the sandbox without a question, because the user
   * has allowed exactly this one. Counts as a use.
   */
  leaves(chatId: string, command: string): boolean;
};

/** A command that has ended */
export type CommandRun = {
  command: string;
  output: string;
  exitCode: number;
  sandboxed: boolean;
  /** How long it ran, without the time that the user took to allow it. Not set if nobody knows */
  seconds?: number;
};

/** An open conversation */
export interface Session {
  readonly id: string;
  /** What was saved up to when it was opened */
  readonly state: ChatState;
  /** Passes on everything that changes from now on. */
  on(listener: (event: ChatEvent) => void): void;
  /** null stands for the default effort of the model. */
  switchTo(model: string, effort: Effort | null): Promise<void>;
  /**
   * Resolves when the message is on its way. The event "finished" tells when the reply is complete.
   * The text can come from the app itself, so read it back with `toMessage`. It names all attached
   * files, also those that the model has to open itself.
   */
  send(text: string, files: ShownFile[]): Promise<void>;
  /** Lets commands in the sandbox read more folders from now on. */
  openFolders(folders: string[]): Promise<void>;
  /**
   * How such commands reach a site: "asked" if the engine asks about each connection, "opened" if
   * `openSite` lets all of them there, and null if there is no way on this computer.
   */
  siteAccess(): Promise<"asked" | "opened" | null>;
  /** Lets commands in the sandbox reach a site from now on. */
  openSite(site: string): Promise<void>;
  /** Ends the reply in progress, if there is one. */
  stop(): Promise<void>;
  close(): Promise<void>;
}

/** Who the user talks to */
export type Role = {
  /**
   * The folder to work in, with its files and the skills/ in it: that of an expert, or that of a
   * project if tsukibito works on a request itself. null for its conversations, which have no files.
   */
  directory: string | null;
  /** The folders in it, such as "knowledge", that it writes to if the user agrees. They may not exist yet */
  writable: string[];
  /**
   * For an expert that can change code. It can then run commands, in a sandbox where the engine has
   * one. null for everyone else.
   */
  workspace: Workspace | null;
  instructions: string;
  /** The user's own, which come last */
  extraInstructions: string;
  tools: Tool[];
  mcpServers: Config["mcpServers"];
};

/** A tool of the app. It asks for the user's consent itself if it needs that. */
export type Tool = {
  name: string;
  description: string;
  parameters: ZodObject;
  /** Whether the model gets the parameters only when it looks for the tool. Saves tokens */
  rare: boolean;
  /** Never throws. Tells the model what went wrong instead. */
  run(input: unknown, call: ToolCall): Promise<ToolOutput>;
};

export type ToolCall = RequestOrigin & { signal?: AbortSignal };

/** `log` is saved with the conversation, but the model doesn't get it. `picture` is an image for the model. */
export type ToolOutput = string | { text: string; log?: string; picture?: Buffer };
