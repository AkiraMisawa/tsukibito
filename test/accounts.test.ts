import type { CopilotClient } from "@github/copilot-sdk";
import { expect, test, vi } from "vitest";
import { CopilotAccounts } from "../server/accounts.ts";
import { NOWHERE, signInAs } from "./accounts.ts";
import { app, get, host, ORIGIN, post, start } from "./harness.ts";

const { host: github } = NOWHERE.copilot;

/** Pretends to be the part of the SDK that needs GitHub's answers. `ended` is how a sign-in ends. */
function fakeClient(ended: Promise<object>) {
  const commands: object[] = [];
  const account = (login: string, more: object) => ({
    accountId: login,
    login,
    host: github,
    ...more,
  });
  const accounts = {
    enumerate: async () => ({
      kind: "accounts",
      items: [
        account("one", { active: true, selectionId: "first", health: "ok" }),
        account("two", { active: false, selectionId: "second", health: "ok" }),
        account("three", { active: false, health: "error", statusMessage: "expired" }),
      ],
    }),
    set: async ({ command }: { command: object }) => void commands.push(command),
    login: {
      begin: async () => ({ flowId: "flow", step: { kind: "open-url", url: `${github}/login` } }),
      advance: () => ended,
    },
  };
  const client = { createSession: async () => ({ rpc: { accounts } }) };
  return { client: client as unknown as CopilotClient, commands };
}

test("lists the accounts and switches to one that can be used", { tags: ["CONF-14"] }, async () => {
  const { client, commands } = fakeClient(Promise.resolve({}));
  const accounts = new CopilotAccounts(client, github, () => {});
  expect((await accounts.view()).accounts).toMatchObject([
    { login: "one", host: "a.invalid", active: true, canUse: true, problem: null },
    { login: "two", active: false, canUse: true, problem: null },
    { login: "three", active: false, canUse: false, problem: "expired" },
  ]);
  await accounts.use("two");
  expect(commands).toEqual([{ kind: "switchActive", selectionId: "second" }]);
  await expect(accounts.use("three")).rejects.toMatchObject({
    problem: { code: "account-unavailable" },
  });
});

test("ends a sign-in, and says so if it can't be kept", { tags: ["CONF-10"] }, async () => {
  const signIn = async (result: object) => {
    const onSignedIn = vi.fn();
    const { promise, resolve } = Promise.withResolvers<object>();
    const { client } = fakeClient(promise);
    const accounts = new CopilotAccounts(client, github, onSignedIn);
    await accounts.signIn();
    expect((await accounts.view()).signInUrl).toBe(`${github}/login`);
    resolve({ kind: "completed", result });
    await vi.waitFor(async () => expect((await accounts.view()).signInUrl).toBeNull());
    return { problem: (await accounts.view()).problem, told: onSignedIn.mock.calls.length };
  };
  expect(await signIn({ status: "completed" })).toEqual({ problem: null, told: 1 });
  const refused = await signIn({ status: "plaintext-consent-required" });
  expect(refused).toMatchObject({ problem: { code: "no-secure-storage" }, told: 0 });
});

test("signs out for good", { tags: ["CONF-14"] }, async () => {
  await host.stop();
  signInAs("one", "two");
  await start(NOWHERE);
  const logins = async () => {
    const { accounts } = await get<{ accounts: { login: string }[] }>("/api/accounts");
    return accounts.map(({ login }) => login);
  };
  expect(await logins()).toEqual(["one", "two"]);
  const id = encodeURIComponent(`${github}:one`);
  // Without GitHub nobody can tell whether the account may be used.
  expect((await post(`/api/accounts/${id}/use`, {})).status).toBe(400);
  expect(await logins()).toEqual(["one", "two"]);
  const init = { method: "DELETE", headers: { origin: ORIGIN } };
  expect((await app.request(`${ORIGIN}/api/accounts/${id}`, init)).status).toBe(204);
  expect(await logins()).toEqual(["two"]);
});
