import { existsSync } from "node:fs";
import { join } from "node:path";
import { CopilotSession, type SessionEvent } from "@microsoft/copilot-sdk";
import { expect, test, vi } from "vitest";
import type { ChatSummary } from "../shared/chat.ts";
import type { ProjectState } from "../shared/projects.ts";
import type { Call } from "./fake-azure.ts";
import { addExpert } from "./folders.ts";
import { createChat, FIRST, get, home, post, put, restartWith, settle } from "./harness.ts";

/** Has the end of a reply that was stopped arrive only when the reply after it asks the user. */
function delayEnds(): void {
  const { on } = CopilotSession.prototype;
  let late: SessionEvent | undefined;
  vi.spyOn(CopilotSession.prototype, "on").mockImplementation(function (
    this: CopilotSession,
    ...given: [(event: SessionEvent) => void] | [type: SessionEvent["type"], listener: () => void]
  ) {
    // Who listens to one type of event only isn't concerned.
    if (given.length === 2) return on.apply(this, given as unknown as Parameters<typeof on>);
    const [listener] = given;
    return on.call(this, (event: SessionEvent) => {
      if (event.type === "session.idle" && event.data.aborted) late = event;
      else listener(event);
      if (!late || event.type !== "permission.requested") return;
      listener(late);
      late = undefined;
    });
  } as typeof on);
}

test("the end of a reply that a pause has stopped doesn't end the one that goes on", { tags: ["PROJ-13"] }, async () => {
  addExpert("stock", "Stock");
  const path = join(home, "experts", "stock", "knowledge", "pears.md");
  const learn: Call = { by: "Instructions for stock", name: "create", args: { path, file_text: "In bags" } };
  const request = { expert: "stock", title: "Count", message: "Please count" };
  const calls = [{ by: "ask_expert", name: "ask_expert", args: request }, learn, learn];
  delayEnds();
  await restartWith({ words: ["Certainly"], calls });
  const { id: project } = await (await post("/api/projects", { name: "Move the stock" })).json();
  await post(`/api/chats/${await createChat({ project })}/messages`, { text: "Go", model: FIRST });
  const count = async () => (await get<ChatSummary[]>("/api/chats")).find(({ title }) => title === "Count")!;
  const asked = () => expect.poll(async () => (await count())?.request?.approvals.length).toBe(1);
  const setState = (state: ProjectState) => put(`/api/projects/${project}/state`, { state });

  await asked();
  await setState("paused");
  await setState("active");
  await asked();
  const { id, request: open } = await count();
  await post(`/api/chats/${id}/approvals/${open!.approvals[0]!.id}`, { decision: "once" });
  await settle();
  expect(existsSync(path)).toBe(true);
  expect((await count()).request!.problem).toBeUndefined();
});
