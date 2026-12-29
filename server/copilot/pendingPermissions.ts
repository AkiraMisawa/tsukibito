import type { PermissionRequest, PermissionRequestResult } from "@microsoft/copilot-sdk";
import type { Verdict } from "../permissions.ts";

type Pending = { sessionId: string; callId: string | undefined; givenUp: AbortController };

/**
 * What the SDK has asked and not heard of yet. It gives that up when a reply is stopped, and must not
 * get an answer then: one that arrives while a conversation closes can keep the conversation from
 * asking anything once it is open again. All that needs a permission fails there from then on.
 */
export class PendingPermissions {
  readonly #all = new Set<Pending>();

  async ask(
    sessionId: string,
    { toolCallId: callId }: PermissionRequest,
    review: (givenUp: AbortSignal) => Promise<Verdict>,
  ): Promise<PermissionRequestResult> {
    const pending = { sessionId, callId, givenUp: new AbortController() };
    this.#all.add(pending);
    try {
      const verdict = await review(pending.givenUp.signal);
      if (pending.givenUp.signal.aborted) return { kind: "no-result" };
      return verdict.allowed
        ? { kind: "approve-once" }
        : { kind: "reject", feedback: verdict.reason };
    } finally {
      this.#all.delete(pending);
    }
  }

  giveUp(sessionId: string, callId: string): void {
    for (const pending of this.#all) {
      if (pending.sessionId === sessionId && pending.callId === callId) pending.givenUp.abort();
    }
  }
}
