import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";
import { commandHooks } from "../server/claude/commands.ts";
import { toAction as fromClaude } from "../server/claude/permissions.ts";
import { sandboxOptions } from "../server/claude/sandbox.ts";
import { commandHooks as copilotHooks } from "../server/copilot/commands.ts";
import { toAction as fromCopilot } from "../server/copilot/permissions.ts";
import { sandboxConfig } from "../server/copilot/sandbox.ts";
import type { CommandRun } from "../server/engine.ts";
import { applyRules, isInside } from "../server/permissions.ts";
import { homeFolder, type HomeFolder } from "../server/homeFolder.ts";
import { ownFolder, programsIn } from "../server/programs.ts";
import { openHome, otherProgramFolders, programFolders, withoutLinks } from "../server/sandbox.ts";
import { configSchema } from "../shared/config.ts";
import { addExpert, write } from "./folders.ts";
import { home } from "./harness.ts";

// test/development.test.ts tries the sandboxes themselves, on computers that have one. These tests
// check on every computer what they are told.

function workspace() {
  const directory = join(home, "work", "one");
  mkdirSync(directory, { recursive: true });
  return { directory, readable: [addExpert("dev", "Developer")], opened: [], sites: [], hidden: [homedir(), home], closed: [] };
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

test("commands can read and reach what the user has opened, and no more", { tags: ["DEV-6", "DEV-22"] }, () => {
  const data = join(home, "data");
  mkdirSync(data);
  const settings = write("config.json", "{}");
  const place = { ...workspace(), opened: [data] };
  const readable = sandboxOptions(place, home).filesystem.allowRead;
  expect(readable).toContain(data);
  const { filesystem, network } = sandboxConfig(place).userPolicy!;
  expect(filesystem!.readonlyPaths).toContain(data);
  // On a Mac, nothing inside of a folder that is denied can be read.
  const isDenied = (path: string) => filesystem!.deniedPaths!.some((denied) => isInside(path, denied));
  expect([data, settings].map(isDenied)).toEqual([false, true]);
  expect(filesystem!.readwritePaths).toEqual([place.directory]);
  expect(network).toEqual({ allowOutbound: false, allowLocalNetwork: false });
  const sites = ["registry.invalid"];
  expect(sandboxConfig({ ...place, sites }).userPolicy!.network).toEqual({
    allowOutbound: true,
    allowedHosts: sites,
    allowLocalNetwork: false,
  });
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
  expect(opened(".cargo", "registry")).toBe(true);
  expect(opened(".cargo", "credentials.toml")).toBe(false);
  expect(opened(".m2", "settings.xml")).toBe(false);

  // The SDK of Copilot would open the settings of programs, too.
  const { allowDevToolAccess, userPolicy } = sandboxConfig(place);
  expect(allowDevToolAccess).toBe(false);
  const { readonlyPaths } = userPolicy!.filesystem!;
  expect(readonlyPaths).toEqual(expect.arrayContaining(place.readable));
  expect(readonlyPaths!.filter((path) => isInside(homedir(), path))).toEqual([]);
});

test("commands see programs outside of the home folder with their parts", { tags: ["DEV-4"] }, () => {
  const above = dirname(homedir());
  const path = [resolve("/opt/tools/bin"), resolve("/srv/scripts"), resolve("/bin"), join(above, "bin"), join(homedir(), "bin")];
  const env = { PATH: path.join(delimiter), JAVA_HOME: resolve("/opt/java"), GOROOT: above };
  // Neither the whole disk nor what the home folder is in
  expect(otherProgramFolders(env)).toEqual([
    resolve("/opt/tools/bin"),
    resolve("/opt/tools"),
    resolve("/srv/scripts"),
    withoutLinks(resolve("/bin")),
    ...(withoutLinks(resolve("/bin")) === "/usr/bin" ? ["/usr"] : []),
    join(above, "bin"),
    resolve("/opt/java"),
  ]);
});

// Root may look everywhere, and Windows has no such modes.
test.skipIf(process.getuid === undefined || process.getuid() === 0)(
  "a folder of PATH that the user may not look into changes nothing",
  { tags: ["DEV-4"] },
  () => {
    const folder = mkdtempSync(join(tmpdir(), "tsukibito-closed-"));
    onTestFinished(() => {
      chmodSync(folder, 0o700);
      rmSync(folder, { recursive: true });
    });
    mkdirSync(join(folder, "bin"));
    chmodSync(folder, 0);
    const PATH = [join(homedir(), "scripts"), join(folder, "bin")].join(delimiter);
    expect(programFolders({ PATH })[0]).toBe(join(homedir(), "scripts"));
    expect(isInside(join(folder, "bin"), folder)).toBe(false);
  },
);

test("the settings choose what commands can read in the home folder", { tags: ["DEV-21"] }, () => {
  const user = withoutLinks(mkdtempSync(join(tmpdir(), "tsukibito-user-")));
  onTestFinished(() => rmSync(user, { recursive: true }));
  vi.stubEnv(process.platform === "win32" ? "USERPROFILE" : "HOME", user);
  const files = "notes.txt data/a.txt data/private/b.txt .ssh/id .npmrc .config/gh/hosts.yml .config/tool/c.json app/chats.db";
  for (const file of files.split(" ")) {
    mkdirSync(dirname(join(user, file)), { recursive: true });
    writeFileSync(join(user, file), "");
  }
  const isIn = (places: string[], file: string) => places.some((one) => isInside(join(user, file), one));
  const isHidden = ({ hidden, closed }: HomeFolder) => files.split(" ").filter((file) => isIn([...hidden, ...closed], file));
  const seen = (sandbox: object) => {
    const settings = homeFolder(configSchema.parse({ sandbox }).sandbox, join(user, "app"));
    const open = [...openHome(settings), ...settings.open];
    // The SDK of Claude gets what is hidden, the one of Copilot what is open.
    if (settings.hidden[0] !== user) expect(isHidden(settings)).toEqual(files.split(" ").filter((file) => !isIn(open, file)));
    return files.split(" ").filter((file) => isIn(open, file));
  };
  expect(seen({})).toEqual([]);
  expect(seen({ homeFolder: "all" })).toEqual(["notes.txt", "data/a.txt", "data/private/b.txt", ".config/tool/c.json"]);
  expect(seen({ homeFolder: "all", closed: ["~/data/private", join(user, "notes.txt")] })).toEqual([
    "data/a.txt",
    ".config/tool/c.json",
  ]);
  // A place of sign-ins is opened by its name only.
  expect(seen({ open: ["~/.npmrc", "~/.config"] })).toEqual([".npmrc", ".config/tool/c.json"]);
  expect(seen({ open: ["~/.ssh/id", "~/data"], closed: ["~/data/private"] })).toEqual(["data/a.txt", ".ssh/id"]);
  expect(seen({ open: ["~", "~/app"], closed: ["~/data"] })).toEqual(["notes.txt", ".config/tool/c.json"]);
  expect(seen({ open: ["~/missing"] })).toEqual([]);
  expect(() => seen({ open: ["data"] })).toThrow("Write the whole path");
});

test("links that lead back and folders that nobody may list don't stop the app", { tags: ["DEV-21"] }, () => {
  const user = withoutLinks(mkdtempSync(join(tmpdir(), "tsukibito-user-")));
  const locked = join(user, ".local", "share");
  onTestFinished(() => {
    chmodSync(locked, 0o700);
    rmSync(user, { recursive: true });
  });
  vi.stubEnv(process.platform === "win32" ? "USERPROFILE" : "HOME", user);
  for (const folder of [".config/gh", ".config/tool", ".local/share/keyrings"]) mkdirSync(join(user, folder), { recursive: true });
  symlinkSync(user, join(user, ".config", "home"), "junction");
  chmodSync(locked, 0o100);
  const settings = homeFolder(configSchema.parse({ sandbox: { homeFolder: "all" } }).sandbox, join(user, "app"));
  expect(openHome(settings)).toEqual([join(user, ".config", "tool")]);
});

test("what the user has closed stays closed", { tags: ["DEV-21"] }, () => {
  const place = workspace();
  const closed = join(home, "experts", "dev", "private");
  mkdirSync(closed);
  const { deniedPaths } = sandboxConfig({ ...place, hidden: [], closed: [closed] }).userPolicy!.filesystem!;
  expect(deniedPaths).toEqual([closed]);
  const access = { directory: place.readable[0]!, writable: [], folders: [], closed: [closed], workspace: null };
  const read = (...path: string[]) => applyRules({ kind: "read", path: join(...path) }, access).kind;
  expect(read(place.readable[0]!, "EXPERT.md")).toBe("allow");
  expect(read(closed, "a.txt")).toBe("deny");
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

test("a line that says what is missing leads to programs, and to what these start", { tags: ["DEV-19", "DEV-20"] }, () => {
  const folder = withoutLinks(mkdtempSync(join(tmpdir(), "tsukibito-programs-")));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  const put = (name: string, text: string) => {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, name), text, { mode: 0o755 });
    return join(folder, name, name);
  };
  const helper = put("helper", "Not a script\n");
  const tool = put("tool", "#!/usr/bin/env -S SOME=thing helper --quiet\n");
  const other = put("other", `#!${helper}\n`);
  vi.stubEnv("PATH", ["helper", "tool", "other"].map((name) => join(folder, name)).join(delimiter));
  expect(programsIn("/bin/npm: line 2: exec: tool: not found")).toEqual([tool, helper]);
  expect(programsIn("other: Permission denied")).toEqual([other, helper]);
  expect(programsIn("tool: 3 files are done")).toEqual([]);
  expect(programsIn("missing: not found")).toEqual([]);
});

test("the user decides which sites commands reach", { tags: ["DEV-6"] }, () => {
  const { directory: workspace_, readable } = workspace();
  const access = { directory: readable[0]!, writable: [], folders: [], closed: [], workspace: workspace_ };
  const reach = (host: string) => applyRules(fromClaude("SandboxNetworkAccess", { host }), access);
  expect(reach("example.com")).toEqual({
    kind: "ask",
    question: { kind: "network", site: "example.com", commands: [] },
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

// test/development.test.ts lets both SDKs call these. Here they get what the SDKs would give them.
test("the app hears of commands that have ended, and the model what the app says", { tags: ["DEV-20", "DEV-26"] }, async () => {
  const runs: CommandRun[] = [];
  let answer: string | null = "Run it again";
  const afterCommand = async (run: CommandRun) => {
    runs.push(run);
    return answer;
  };

  const claude = async (event: object) => {
    const [{ hooks: [hook] = [] } = {}] = commandHooks(true, afterCommand)!.PostToolUse!;
    const said = await hook!(event as never, undefined, { signal: new AbortController().signal });
    return (said as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext;
  };
  const failed = { hook_event_name: "PostToolUseFailure", tool_input: { command: "a" }, error: "Exit code 127\nno a", duration_ms: 1500 };
  expect(await claude(failed)).toBe(answer);
  expect(await claude({ ...failed, error: "Stopped" })).toBeUndefined();
  await claude({ ...failed, tool_input: { command: "a", dangerouslyDisableSandbox: true } });
  const tool_response = { stdout: "b", stderr: "c" };
  const ended = { hook_event_name: "PostToolUse", tool_input: { command: "a | b" }, tool_response, duration_ms: 2000 };
  await claude(ended);
  await claude({ ...ended, tool_response: { ...tool_response, returnCodeInterpretation: "Files differ" } });
  // These haven't ended by themselves.
  await claude({ ...ended, tool_response: { ...tool_response, backgroundTaskId: "1" } });
  await claude({ ...ended, tool_response: { ...tool_response, interrupted: true } });
  expect(runs.splice(0)).toEqual([
    { command: "a", output: "no a", exitCode: 127, sandboxed: true, seconds: 1.5 },
    { command: "a", output: "no a", exitCode: 127, sandboxed: false, seconds: 1.5 },
    { command: "a | b", output: "b\nc", exitCode: 0, sandboxed: true, seconds: 2 },
    { command: "a | b", output: "b\nc", exitCode: 1, sandboxed: true, seconds: 2 },
  ]);

  const { begin, onPostToolUse } = copilotHooks(afterCommand);
  const copilot = async (toolArgs: object, text: string, exitCode?: number, isSandboxed = true) => {
    const toolResult = {
      textResultForLlm: text,
      contents: exitCode === undefined ? [] : [{ type: "shell_exit", exitCode }],
      structuredContent: { shellId: "0" },
      toolTelemetry: { properties: { sandboxApplied: String(isSandboxed) } },
    };
    const said = await onPostToolUse({ toolName: "bash", toolArgs, toolResult, toolCallId: "1" } as never, { sessionId: "a" });
    return said && (said.modifiedResult as { textResultForLlm: string }).textResultForLlm;
  };
  expect(await copilot({ command: "a" }, "no a", 127)).toBe("no a\nRun it again");
  const ending = "<shellId: 0 completed with exit code 127>";
  expect(await copilot({ command: "a" }, `no a\n${ending}`, 127, false)).toBe(`no a\n${ending}\nRun it again`);
  // This one goes on in the background until its output is read.
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  begin("1");
  expect(await copilot({ command: "b" }, "")).toBeUndefined();
  vi.advanceTimersByTime(3000);
  expect(await copilot({ shellId: "0" }, "no b", 1)).toBe("no b\nRun it again");
  expect(runs).toEqual([
    { command: "a", output: "no a", exitCode: 127, sandboxed: true },
    { command: "a", output: "no a", exitCode: 127, sandboxed: false },
    { command: "b", output: "no b", exitCode: 1, sandboxed: true, seconds: 3 },
  ]);

  answer = null;
  expect(await copilot({ command: "a" }, "fine", 0)).toBeUndefined();
  const note = "<this failure may be caused by the active sandbox policy. Do not attempt workarounds>";
  const instead = await copilot({ command: "a" }, `no a\n${note}`, 1);
  expect(instead).toMatch(/^no a\n<The sandbox may have stopped this\. .*look for a way that stays inside it/);
  expect(instead).not.toContain("workarounds");
});
