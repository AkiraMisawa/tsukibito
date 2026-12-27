import { setTimeout } from "node:timers/promises";
import type { CopilotClient, CopilotSession } from "@github/copilot-sdk";
import type { Account, Accounts } from "../../shared/settings.ts";
import type { Problem } from "../../shared/problems.ts";
import { toProblem, UserError } from "../errors.ts";

const GITHUB = "https://github.com";

/** How long saving a change may take, and how often to look */
const SAVE_MS = 10_000;
const CHECK_MS = 20;

type SignIn = { flowId: string; url: string };

/** GitHub accounts for Copilot. The SDK stores the credentials, in the keychain of the OS. */
export class CopilotAccounts {
  readonly #client: CopilotClient;
  readonly #host: string;
  readonly #onSignedIn: () => void;
  #session: Promise<CopilotSession> | null = null;
  #signIn: SignIn | null = null;
  #problem: Problem | null = null;

  constructor(client: CopilotClient, host: string, onSignedIn: () => void) {
    this.#client = client;
    this.#host = host;
    this.#onSignedIn = onSignedIn;
  }

  async view(): Promise<Accounts> {
    const accounts = (await this.#list()).map(
      ({ accountId, login, host, active, selectionId, health, statusMessage }): Account => ({
        id: accountId ?? null,
        login,
        host: new URL(host).host,
        active,
        canUse: selectionId !== undefined,
        problem: health === "error" ? (statusMessage ?? health) : null,
      }),
    );
    return { accounts, signInUrl: this.#signIn?.url ?? null, problem: this.#problem };
  }

  /** Starts a sign-in in the browser. `view` has the page to open until it ends. */
  async signIn(): Promise<void> {
    if (this.#signIn) return;
    this.#problem = null;
    const { login } = await this.#rpc();
    const kind = this.#host === GITHUB ? "githubDotCom" : "proxima";
    let { flowId, step } = await login.begin({ kind, method: "web" });
    if (step.kind === "input-required") {
      step = await login.advance({ flowId, input: new URL(this.#host).host });
    }
    if (step.kind !== "open-url") throw new Error(`Unexpected step in the sign-in: ${step.kind}`);
    this.#signIn = { flowId, url: step.url };
    void this.#finishSignIn(flowId);
  }

  /** Makes an account the one to use. Takes effect when the client starts the next time. */
  async use(id: string): Promise<void> {
    const { selectionId } = await this.#get(id);
    if (!selectionId) throw new UserError("account-unavailable");
    const { set } = await this.#rpc();
    await set({ command: { kind: "switchActive", selectionId } });
    await this.#saved(id, (account) => account?.active === true);
  }

  /** Takes effect when the client starts the next time. */
  async signOut(id: string): Promise<void> {
    const { set } = await this.#rpc();
    await set({ command: { kind: "logout", accountId: id } });
    await this.#saved(id, (account) => !account);
  }

  async close(): Promise<void> {
    const session = await this.#session;
    if (session) await this.#client.deleteSession(session.sessionId);
  }

  async #finishSignIn(flowId: string): Promise<void> {
    try {
      const { login } = await this.#rpc();
      // Resolves once the user has answered in the browser.
      const step = await login.advance({ flowId });
      if (step.kind === "completed" && step.result.status === "completed") this.#onSignedIn();
      else if (step.kind === "completed") throw new UserError("no-secure-storage");
      else throw new Error(`Unexpected step in the sign-in: ${step.kind}`);
    } catch (error) {
      this.#problem = toProblem(error);
    } finally {
      this.#signIn = null;
    }
  }

  /**
   * Waits until a change is on the disk. The SDK can answer earlier, and a client that stops then
   * loses the change.
   */
  async #saved(id: string, isDone: (account?: { active: boolean }) => boolean): Promise<void> {
    const until = Date.now() + SAVE_MS;
    while (!isDone((await this.#list()).find(({ accountId }) => accountId === id))) {
      if (Date.now() > until) throw new Error("The change of the account was not saved");
      await setTimeout(CHECK_MS);
    }
  }

  async #get(id: string) {
    const account = (await this.#list()).find(({ accountId }) => accountId === id);
    if (!account) throw new UserError("account-unavailable");
    return account;
  }

  async #list() {
    const { enumerate } = await this.#rpc();
    const result = await enumerate({ query: { kind: "accounts" } });
    const items = result.kind === "accounts" ? result.items : [];
    // The sign-in of the GitHub CLI is meant for something else.
    return items.filter(({ authSource }) => authSource !== "gh");
  }

  /** The SDK offers accounts only inside a session, so one without any tools is kept for them. */
  async #rpc() {
    this.#session ??= this.#client.createSession({
      availableTools: [],
      onPermissionRequest: () => ({ kind: "user-not-available" }),
    });
    return (await this.#session).rpc.accounts;
  }
}
