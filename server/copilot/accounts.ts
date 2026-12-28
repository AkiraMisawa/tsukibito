import type { CopilotClient } from "@microsoft/copilot-sdk";
import type { Account, Accounts } from "../../shared/settings.ts";
import type { Problem } from "../../shared/problems.ts";
import { toProblem, UserError } from "../errors.ts";

const GITHUB = "https://github.com";

type SignIn = { flowId: string; url: string };

/** GitHub accounts for Copilot. The SDK stores the credentials, in the keychain of the OS. */
export class CopilotAccounts {
  readonly #client: CopilotClient;
  readonly #host: string;
  readonly #onSignedIn: () => void;
  #signIn: SignIn | null = null;
  #problem: Problem | null = null;

  constructor(client: CopilotClient, host: string, onSignedIn: () => void) {
    this.#client = client;
    this.#host = host;
    this.#onSignedIn = onSignedIn;
  }

  async view(): Promise<Accounts> {
    const accounts = await this.#list();
    return { accounts, signInUrl: this.#signIn?.url ?? null, problem: this.#problem };
  }

  /** Starts a sign-in in the browser. `view` has the page to open until it ends. */
  async signIn(): Promise<void> {
    if (this.#signIn) return;
    this.#problem = null;
    const { authenticate } = this.#rpc;
    const { host } = new URL(this.#host);
    const { flowId } = await authenticate.begin(
      this.#host === GITHUB ? { kind: "gitHub" } : { kind: "gitHubEnterpriseCloud", host },
    );
    const step = await authenticate.advance({ flowId });
    if (step.kind !== "open-url") throw new Error(`Unexpected step in the sign-in: ${step.kind}`);
    this.#signIn = { flowId, url: step.url };
    void this.#finishSignIn(flowId);
  }

  /** Makes an account the one to use. Takes effect when the client starts the next time. */
  async use(id: string): Promise<void> {
    const account = (await this.#list()).find((account) => account.id === id);
    if (!account?.canUse) throw new UserError("account-unavailable");
    await this.#activate(id);
  }

  /** Takes effect when the client starts the next time. */
  async signOut(accountId: string): Promise<void> {
    await this.#rpc.logout({ accountId });
  }

  async #finishSignIn(flowId: string): Promise<void> {
    try {
      // Resolves once the user has answered in the browser.
      const step = await this.#rpc.authenticate.advance({ flowId });
      if (step.kind === "plaintext-consent-required") {
        await this.#rpc.authenticate.cancel({ flowId });
        throw new UserError("no-secure-storage");
      }
      if (step.kind === "failed") throw new Error(step.message);
      if (step.kind !== "completed") throw new Error(`Unexpected step in the sign-in: ${step.kind}`);
      await this.#activate(step.account.accountId);
      this.#onSignedIn();
    } catch (error) {
      this.#problem = toProblem(error);
    } finally {
      this.#signIn = null;
    }
  }

  /** The SDK offers this only inside a session, and keeps the choice for all that start later. */
  async #activate(accountId: string): Promise<void> {
    const session = await this.#client.createSession({
      tools: { availableTools: [] },
      permissions: { onRequest: () => ({ kind: "user-not-available" }) },
    });
    await session.rpc.account
      .setActive({ accountId })
      .finally(() => this.#client.deleteSession(session.sessionId));
  }

  async #list(): Promise<Account[]> {
    const [saved, { authInfo: used }] = await Promise.all([
      this.#rpc.list(),
      this.#rpc.getCurrentAuth(),
    ]);
    const accounts = saved.map(({ accountId, login, host, health, statusMessage }): Account => {
      const isRefused = health === "error" || health === "unavailable";
      return {
        id: accountId,
        login,
        host: new URL(host).host,
        active: used?.type === "user" && used.host === host && used.login === login,
        canUse: !isRefused,
        problem: isRefused ? (statusMessage ?? health) : null,
      };
    });
    if (used?.type !== "env") return accounts;
    const { login, host } = used;
    const given = { id: null, login: login ?? used.envVar ?? "", host: new URL(host).host };
    return [...accounts, { ...given, active: true, canUse: true, problem: null }];
  }

  get #rpc() {
    return this.#client.rpc.account;
  }
}
