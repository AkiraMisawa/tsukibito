import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, readFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import type { CopilotClient } from "@microsoft/copilot-sdk";
import { expect, onTestFinished, test, vi } from "vitest";
import { Agent } from "../server/agent.ts";
import { parseConfig } from "../server/config.ts";
import { CopilotAccounts } from "../server/copilot/accounts.ts";
import { CopilotEngine } from "../server/copilot/engine.ts";
import type { EngineHooks } from "../server/engine.ts";
import { NOWHERE, signInAs, startFakeGitHub } from "./fake-github.ts";
import { write } from "./folders.ts";
import {
  app,
  createChat,
  FIRST,
  get,
  home,
  host,
  ORIGIN,
  post,
  restartWith,
  start,
  watchUntil,
} from "./harness.ts";

const { host: github } = NOWHERE.copilot;

/** Pretends to be the part of the SDK that needs GitHub's answers. `ended` is how a sign-in ends. */
function fakeClient(ended: Promise<object>) {
  const chosen: string[] = [];
  const account = (login: string, more: object) => ({
    accountId: `id of ${login}`,
    login,
    host: github,
    ...more,
  });
  const { promise: asked, resolve } = Promise.withResolvers<object>();
  resolve({ kind: "open-url", url: `${github}/login` });
  const steps = [asked, ended];
  const rpc = {
    account: {
      list: async () => [
        account("one", { health: "available" }),
        account("two", { health: "warning", statusMessage: "not checked" }),
        account("three", { health: "error", statusMessage: "expired" }),
      ],
      getCurrentAuth: async () => ({ authInfo: { type: "user", host: github, login: "one" } }),
      authenticate: {
        begin: async () => ({ flowId: "flow" }),
        advance: () => steps.shift(),
        cancel: async () => {},
      },
    },
  };
  const setActive = async ({ accountId }: { accountId: string }) => void chosen.push(accountId);
  const client = {
    rpc,
    createSession: async () => ({ sessionId: "hidden", rpc: { account: { setActive } } }),
    deleteSession: async () => {},
  };
  return { client: client as unknown as CopilotClient, chosen };
}

test("lists the accounts and switches to one that can be used", { tags: ["CONF-14"] }, async () => {
  const { client, chosen } = fakeClient(Promise.resolve({}));
  const accounts = new CopilotAccounts(client, github, () => {});
  expect((await accounts.view()).accounts).toMatchObject([
    { login: "one", host: "a.invalid", active: true, canUse: true, problem: null },
    { login: "two", active: false, canUse: true, problem: null },
    { login: "three", active: false, canUse: false, problem: "expired" },
  ]);
  await accounts.use("id of two");
  await expect(accounts.use("id of three")).rejects.toMatchObject({
    problem: { code: "account-unavailable" },
  });
  expect(chosen).toEqual(["id of two"]);
});

test("lets Copilot use the keychain", { tags: ["CONF-25"] }, async () => {
  // Stands in for the program of the SDK, and ends at once.
  const told = join(home, "told");
  const script = `require("fs").writeFileSync(${JSON.stringify(told)}, String(process.env.COPILOT_DISABLE_KEYTAR))`;
  vi.stubEnv("COPILOT_CLI_PATH", write("runtime.js", script));
  const disabled = async () => {
    const engine = new CopilotEngine(parseConfig("{}"), home, {} as EngineHooks, () => {});
    await expect(engine.start()).rejects.toThrow();
    return readFileSync(told, "utf8");
  };
  // The tests keep out of the keychain of whoever runs them.
  expect(await disabled()).toBe("1");
  vi.stubEnv("COPILOT_DISABLE_KEYTAR", undefined);
  expect(await disabled()).toBe("undefined");
});

test("ends a sign-in, and says so if it can't be kept", { tags: ["CONF-10"] }, async () => {
  const signIn = async (step: object) => {
    const onSignedIn = vi.fn();
    const { promise, resolve } = Promise.withResolvers<object>();
    const { client, chosen } = fakeClient(promise);
    const accounts = new CopilotAccounts(client, github, onSignedIn);
    await accounts.signIn();
    expect((await accounts.view()).signInUrl).toBe(`${github}/login`);
    resolve(step);
    await vi.waitFor(async () => expect((await accounts.view()).signInUrl).toBeNull());
    const { problem } = await accounts.view();
    return { problem, chosen, told: onSignedIn.mock.calls.length };
  };
  const completed = { kind: "completed", account: { accountId: "id of four" } };
  expect(await signIn(completed)).toEqual({ problem: null, chosen: ["id of four"], told: 1 });
  const unsafe = await signIn({ kind: "plaintext-consent-required" });
  expect(unsafe).toMatchObject({ problem: { code: "no-secure-storage" }, chosen: [], told: 0 });
  const failed = await signIn({ kind: "failed", reason: "other", message: "GitHub said no" });
  expect(failed).toMatchObject({ problem: { detail: "GitHub said no" }, chosen: [], told: 0 });
});

type Listed = { accounts: { id: string; login: string; active: boolean; canUse: boolean }[] };
const listed = async () => (await get<Listed>("/api/accounts")).accounts;

test("switches between real accounts and signs out for good", { tags: ["CONF-14"] }, async () => {
  await host.stop();
  const requests = await startFakeGitHub();
  signInAs("one", "two");
  await start(NOWHERE);
  expect(await listed()).toMatchObject([
    { login: "one", active: true, canUse: true },
    { login: "two", active: false, canUse: true },
  ]);

  const [one, two] = (await listed()).map(({ id }) => encodeURIComponent(id));
  expect((await post(`/api/accounts/${two}/use`, {})).status).toBe(204);
  expect((await listed()).find(({ active }) => active)?.login).toBe("two");
  requests.length = 0;
  await get("/api/models");
  expect(new Set(requests.map(({ token }) => token))).toEqual(new Set(["token of two"]));

  const init = { method: "DELETE", headers: { origin: ORIGIN } };
  expect((await app.request(`${ORIGIN}/api/accounts/${one}`, init)).status).toBe(204);
  expect((await listed()).map(({ login }) => login)).toEqual(["two"]);
});

test("shows the account of a token that is meant for Copilot", { tags: ["CONF-14"] }, async () => {
  await host.stop();
  await startFakeGitHub();
  vi.stubEnv("COPILOT_GITHUB_TOKEN", "github_pat_sample");
  await start(NOWHERE);
  expect(await listed()).toMatchObject([
    { id: null, login: "github_pat_sample", active: true, canUse: true },
  ]);
});

test(
  "a new account is used once no reply is in progress",
  { tags: ["CONF-10", "CONF-14"] },
  async () => {
    const starting = vi.spyOn(Agent, "start");
    onTestFinished(() => starting.mockRestore());
    const requests = await startFakeGitHub();
    await host.stop();
    signInAs("one");
    const goesOn = Promise.withResolvers<void>();
    await restartWith({ words: ["One ", "two"], until: goesOn.promise }, NOWHERE);
    const id = await createChat();
    await post(`/api/chats/${id}/messages`, { text: "Count", model: FIRST });
    // Until then, Copilot may be reading the file with the accounts.
    await watchUntil(id, (s) => s.messages.at(-1)?.role === "assistant");

    signInAs("two", "one");
    const onSignedIn = starting.mock.lastCall![2].onSignedIn!;
    onSignedIn();
    const askedAs = async () => {
      await get("/api/models");
      return requests.at(-1)?.token;
    };
    expect(await askedAs()).toBe("token of one");
    goesOn.resolve();
    await expect.poll(askedAs, { timeout: 10_000 }).toBe("token of two");
    // The change ends the streams, perhaps before they tell of the end of the reply.
    const { messages, error } = await watchUntil(id, (s) => !s.running && s.messages.length > 1);
    expect([messages.at(-1)!.text, error]).toEqual(["One two", null]);
  },
);

test("npm run login signs in for tsukibito alone", { tags: ["CONF-5", "CONF-10"] }, async () => {
  // Stands in for npx, which would download the CLI of Copilot.
  write("bin/npx.cmd", "@echo %* in %COPILOT_HOME% with [%GH_TOKEN%]\r\n@exit /b 3\r\n");
  chmodSync(
    write("bin/npx", '#!/bin/sh\necho "$@ in $COPILOT_HOME with [$GH_TOKEN]"\nexit 3\n'),
    0o755,
  );
  const PATH = [join(home, "bin"), process.env.PATH].join(delimiter);
  const env = { ...process.env, PATH, TSUKIBITO_HOME: home, GH_TOKEN: "secret" };
  const child = spawn(process.execPath, ["server/login.ts"], { env });
  const [output, [code]] = await Promise.all([child.stdout.toArray(), once(child, "exit")]);
  const told = Buffer.concat(output).toString().trim();
  expect(told).toBe(`--yes @github/copilot login in ${join(home, "copilot")} with []`);
  expect(code).toBe(3);
});

/** Puts a GitHub CLI in front of a real one. On a Mac, that gets its token from the keychain. */
function signInToGitHubCli(): void {
  const cli = write("bin/gh", '#!/bin/sh\n[ "$1 $2" = "auth token" ] && echo "token of gh"\n');
  chmodSync(cli, 0o755);
  vi.stubEnv("PATH", [dirname(cli), process.env.PATH].join(delimiter));
}

/** What the sign-in of the GitHub CLI was used for, apart from asking whose it is */
function usesOfGitHubCli(requests: { path: string; token: string }[]): string[] {
  const identity = ["/copilot_internal/user", "/copilot_internal/team_customizations", "/meta"];
  return requests
    .filter(({ path, token }) => token === "token of gh" && !identity.includes(path))
    .map(({ path }) => path);
}

// On Windows, only a real program could stand in for gh.exe.
test.skipIf(process.platform === "win32")(
  "does not use the sign-in of the GitHub CLI",
  { tags: ["CONF-4", "CONF-5"] },
  async () => {
    await host.stop();
    const requests = await startFakeGitHub();
    signInToGitHubCli();
    await start(NOWHERE);
    expect(await listed()).toEqual([]);
    const azure = [{ provider: "azure" }, { provider: "azure" }];
    expect(await get("/api/models")).toMatchObject({ options: azure, problems: [] });

    // An expert or a conversation can still ask for a model of Copilot.
    const id = await createChat();
    const reply = await post(`/api/chats/${id}/messages`, { text: "Hi", model: "claude-x" });
    expect(await reply.json()).toMatchObject({ error: { code: "copilot-failed" } });
    await post(`/api/chats/${id}/messages`, { text: "Hi", model: FIRST });
    await watchUntil(id, (state) => !state.running && state.messages.length > 1);
    expect(usesOfGitHubCli(requests)).toEqual([]);

    await host.stop();
    signInAs("one");
    await start(NOWHERE);
    expect((await listed()).map(({ login }) => login)).toEqual(["one"]);
    expect(usesOfGitHubCli(requests)).toEqual([]);
  },
);
