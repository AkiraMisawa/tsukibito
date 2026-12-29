import type { ChatSummary, Message, Models } from "../shared/chat.ts";
import { providerOf } from "../shared/models.ts";
import { isClaudeChat } from "./claude/engine.ts";
import type { Answer, Engine, Prompt, Role, Session } from "./engine.ts";

/** The engines as one. A conversation stays with the engine that ran its first model. */
export class Engines implements Engine {
  readonly #claude: Engine;
  readonly #copilot: Engine;

  constructor(claude: Engine, copilot: Engine) {
    this.#claude = claude;
    this.#copilot = copilot;
  }

  async start(): Promise<void> {
    await Promise.all(this.#all.map((engine) => engine.start()));
  }

  async stop(): Promise<void> {
    await Promise.all(this.#all.map((engine) => engine.stop()));
  }

  async models(): Promise<Models> {
    const models = await Promise.all([this.#copilot.models(), this.#claude.models()]);
    return {
      options: models.flatMap(({ options }) => options),
      problems: models.flatMap(({ problems }) => problems),
    };
  }

  newId(model: string): string {
    return this.#engineOf(model).newId(model);
  }

  ask(prompt: Prompt): Promise<Answer> {
    return this.#engineOf(prompt.model).ask(prompt);
  }

  create(id: string, role: Role, model: string): Promise<Session> {
    return this.#owner(id).create(id, role, model);
  }

  resume(id: string, role: Role): Promise<Session | undefined> {
    return this.#owner(id).resume(id, role);
  }

  async chats(): Promise<ChatSummary[]> {
    return (await Promise.all(this.#all.map((engine) => engine.chats()))).flat();
  }

  read(id: string, options?: { graphs: boolean }): Promise<Message[]> {
    return this.#owner(id).read(id, options);
  }

  delete(id: string): Promise<void> {
    return this.#owner(id).delete(id);
  }

  get #all(): Engine[] {
    return [this.#copilot, this.#claude];
  }

  #engineOf(model: string): Engine {
    return providerOf(model) === "claude" ? this.#claude : this.#copilot;
  }

  #owner(id: string): Engine {
    return isClaudeChat(id) ? this.#claude : this.#copilot;
  }
}
