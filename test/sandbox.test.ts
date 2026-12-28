import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { toAction as fromClaude } from "../server/claude/permissions.ts";
import { sandboxOptions } from "../server/claude/sandbox.ts";
import { toAction as fromCopilot } from "../server/copilot/permissions.ts";
import { sandboxConfig } from "../server/copilot/sandbox.ts";
import { applyRules, isInside } from "../server/permissions.ts";
import { ownFolder } from "../server/programs.ts";
import { programFolders } from "../server/sandbox.ts";
import { addExpert, write } from "./folders.ts";
import { home } from "./harness.ts";

// test/development.test.ts tries the sandboxes themselves, on computers that have one. These tests
// check on every computer what they are told.

function workspace() {
  const directory = join(home, "work", "one");
  mkdirSync(directory, { recursive: true });
  return { directory, readable: [addExpert("dev", "Developer")], programs: [], hidden: [homedir(), home] };
}

test("commands can write only to the copies", { tags: ["DEV-3"] }, () => {
  const place = workspace();
  const { directory, readable, hidden } = place;
  const cwd = readable[0]!;
  expect(sandboxOptions(place, cwd)).toMatchObject({
    enabled: true,
    failIfUnavailable: true,
    filesystem: { allowWrite: [directory], denyWrite: [cwd], denyRead: hidden },
  });
  expect(sandboxConfig(place)).toMatchObject({
    enabled: true,
    userPolicy: { filesystem: { readwritePaths: [directory] } },
  });
});

test("the sandbox hides the data of the app, but not the copies", { tags: ["DEV-4"] }, () => {
  const place = workspace();
  const settings = write("config.json", "{}");
  const others = [write("work/two/a.txt", ""), write("experts/other/EXPERT.md", "")];
  const { deniedPaths } = sandboxConfig(place).userPolicy!.filesystem!;
  const isDenied = (path: string) => deniedPaths!.some((denied) => isInside(path, denied));
  expect([settings, ...others].map(isDenied)).toEqual([true, true, true]);
  // The SDK opens nothing inside of a folder that is denied.
  expect([place.directory, ...place.readable].map(isDenied)).toEqual([false, false]);
});

test("commands get no variables with keys", { tags: ["DEV-4"] }, () => {
  const secret = ["GH_TOKEN", "AZURE_OPENAI_API_KEY", "DB_PASSWORD", "aws_secret_access_key", "GITLAB_PAT"];
  const harmless = ["GIT_CONFIG_KEY_0", "MONKEY_BUSINESS", "PATTERN", "PASSENGERS"];
  for (const name of [...secret, ...harmless]) vi.stubEnv(name, "x");
  const place = workspace();
  const { credentials } = sandboxOptions(place, home);
  const kept = credentials!.envVars!.map(({ name, mode }) => `${name}: ${mode}`);
  const replaced = Object.keys(sandboxConfig(place).credentials!.envVars!);
  // Windows writes all of them in capitals.
  const has = (names: string[], name: string) =>
    names.some((one) => one.toLowerCase() === name.toLowerCase());
  for (const name of secret) {
    expect(has(kept, `${name}: deny`), name).toBe(true);
    expect(has(replaced, name), name).toBe(true);
  }
  for (const name of harmless) {
    expect(has(kept, `${name}: deny`), name).toBe(false);
    expect(has(replaced, name), name).toBe(false);
  }
});

test("commands see only programs in the home folder", { tags: ["DEV-4"] }, () => {
  const place = workspace();
  const own = (...parts: string[]) => join(homedir(), ...parts);
  const path = [
    own(".tools", "node", "bin"),
    own(".pyenv", "shims"),
    own(".cargo", "bin"),
    own("scripts"),
    homedir(),
    own("bin"),
    own("..", "shared", "bin"),
  ];
  const folders = programFolders({ PATH: path.join(delimiter) });
  expect(folders.slice(0, 5)).toEqual([
    own(".tools", "node"),
    own(".pyenv"),
    own(".cargo", "bin"),
    own("scripts"),
    own("bin"),
  ]);
  const opened = (...parts: string[]) => folders.some((folder) => isInside(own(...parts), folder));
  expect(opened(".gitconfig")).toBe(true);
  expect(opened(".local", "lib", "python3.14")).toBe(true);
  expect(opened(".local", "share", "keyrings")).toBe(false);
  expect(opened(".cargo", "credentials.toml")).toBe(false);

  const { readonlyPaths } = sandboxConfig(place).userPolicy!.filesystem!;
  const nix = existsSync("/nix/store") ? ["/nix/store"] : [];
  expect(readonlyPaths).toEqual([...place.readable, ...nix]);
});

test("only the own folder of a program is opened", { tags: ["DEV-19"] }, () => {
  const own = (...parts: string[]) => join(homedir(), ...parts);
  const repository = mkdtempSync(own(".tsukibito-test-"));
  onTestFinished(() => rmSync(repository, { recursive: true }));
  mkdirSync(join(repository, "code", ".git"), { recursive: true });
  const script = join(repository, "code", "bin", "run.sh");
  for (const [file, folder] of [
    [own(".agent", "node", "bin", "npm"), own(".agent", "node")],
    [own(".agent", "node", "lib", "node_modules", "npm", "bin", "npm-cli.js"), own(".agent", "node", "lib", "node_modules", "npm")],
    [own(".agent", "node_modules", "@acme", "tool", "cli.js"), own(".agent", "node_modules", "@acme", "tool")],
    [own("Applications", "Tool.app", "Contents", "MacOS", "tool"), own("Applications", "Tool.app")],
    // Settings and sign-ins can be beside these.
    [own(".agent", "bin", "npm"), own(".agent", "bin")],
    [own("bin", "npm"), own("bin")],
    [own(".config", "tool", "bin", "tool"), own(".config", "tool", "bin")],
    [own(".local", "share", "tool", "lib", "a.py"), own(".local", "share", "tool", "lib")],
    [own(".local", "share", "uv", "tools", "ruff", "bin", "ruff"), own(".local", "share", "uv", "tools", "ruff")],
    [own(".agent", "start.js"), own(".agent", "start.js")],
    [script, script],
    [own(".agent", "auth.json"), null],
    [own(".npmrc"), null],
    [own(".ssh", "id_ed25519"), null],
  ] as const) {
    expect(ownFolder(file, homedir()), file).toBe(folder);
  }
});

test("the user decides which sites commands reach", { tags: ["DEV-6"] }, () => {
  const { directory: workspace_, readable } = workspace();
  const access = { directory: readable[0]!, writable: [], folders: [], workspace: workspace_ };
  const reach = (host: string) => applyRules(fromClaude("SandboxNetworkAccess", { host }), access);
  expect(reach("example.com")).toEqual({
    kind: "ask",
    question: { kind: "network", site: "example.com" },
  });
  for (const host of ["localhost", "app.localhost", "127.0.0.1", "127.1", "0.0.0.0", "::1", "[::1]"]) {
    expect(reach(host), host).toMatchObject({ kind: "deny" });
  }
  // Without repositories there are no commands.
  const none = { ...access, workspace: null };
  expect(applyRules({ kind: "network", site: "example.com" }, none)).toMatchObject({ kind: "deny" });
  const { network } = sandboxConfig(workspace()).userPolicy!;
  expect(network).toEqual({ allowOutbound: false, allowLocalNetwork: false });
});

test("a command that asks to leave the sandbox is not in it", { tags: ["DEV-5"] }, () => {
  const command = "npm test";
  const claude = (input: object, hasSandbox: boolean) =>
    fromClaude("Bash", { command, ...input }, hasSandbox);
  const copilot = (more: object, hasSandbox: boolean) =>
    fromCopilot({ kind: "shell", fullCommandText: command, ...more } as never, hasSandbox);
  for (const [toAction, leave] of [
    [claude, { dangerouslyDisableSandbox: true }],
    [copilot, { requestSandboxBypass: true }],
  ] as const) {
    expect(toAction({}, true)).toEqual({ kind: "command", command, sandboxed: true });
    expect(toAction(leave, true)).toMatchObject({ sandboxed: false });
    expect(toAction({}, false)).toMatchObject({ sandboxed: false });
  }
});
