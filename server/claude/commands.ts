import type { HookCallback, HookInput, Options } from "@anthropic-ai/claude-agent-sdk";
import type { CommandRun } from "../engine.ts";

/** How the error of a command begins */
const EXIT_CODE = /^Exit code (\d+)\n?/;

/** Tells the app about every command in the sandbox that has ended, and the model what the app says to it. */
export function commandHooks(afterCommand: (run: CommandRun) => Promise<string | null>): Options["hooks"] {
  const hook: HookCallback = async (input) => {
    const run = toRun(input);
    const additionalContext = run && (await afterCommand(run));
    if (!additionalContext) return {};
    const hookEventName = input.hook_event_name as "PostToolUse" | "PostToolUseFailure";
    return { hookSpecificOutput: { hookEventName, additionalContext } };
  };
  const hooks = [{ matcher: "Bash", hooks: [hook] }];
  return { PostToolUse: hooks, PostToolUseFailure: hooks };
}

function toRun(input: HookInput): CommandRun | null {
  if (input.hook_event_name !== "PostToolUse" && input.hook_event_name !== "PostToolUseFailure") return null;
  const given = input.tool_input as { command: string; dangerouslyDisableSandbox?: boolean };
  if (given.dangerouslyDisableSandbox) return null;
  if (input.hook_event_name === "PostToolUse") {
    const { stdout, stderr } = input.tool_response as { stdout: string; stderr: string };
    return { command: given.command, output: `${stdout}\n${stderr}`, exitCode: 0 };
  }
  // Without a code, the command was stopped.
  const [start, code] = EXIT_CODE.exec(input.error) ?? [];
  if (start === undefined) return null;
  return { command: given.command, output: input.error.slice(start.length), exitCode: Number(code) };
}
