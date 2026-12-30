import type { HookCallback, HookInput, Options } from "@anthropic-ai/claude-agent-sdk";
import type { CommandRun } from "../engine.ts";

/** The result of a command, which the types of the SDK leave open */
type Result = {
  stdout: string;
  stderr: string;
  interrupted?: boolean;
  backgroundTaskId?: string;
  /** Set for exit code 1 of programs such as "diff" and "grep", which Claude Code doesn't take for a failure */
  returnCodeInterpretation?: string;
};

/** How the error of a command begins */
const EXIT_CODE = /^Exit code (\d+)\n?/;

/**
 * Tells the app about every command that has ended, and the model what the app says to it.
 * `hasSandbox` tells whether commands run in a sandbox unless they leave it.
 */
export function commandHooks(
  hasSandbox: boolean,
  afterCommand: (run: CommandRun) => Promise<string | null>,
): Options["hooks"] {
  const hook: HookCallback = async (input) => {
    const run = toRun(input, hasSandbox);
    const additionalContext = run && (await afterCommand(run));
    if (!additionalContext) return {};
    const hookEventName = input.hook_event_name as "PostToolUse" | "PostToolUseFailure";
    return { hookSpecificOutput: { hookEventName, additionalContext } };
  };
  const hooks = [{ matcher: "Bash", hooks: [hook] }];
  return { PostToolUse: hooks, PostToolUseFailure: hooks };
}

/** Has the agent go on when it is about to end its reply, as long as there is something to do. */
export function endingHook(ending: () => Promise<string | null>): Options["hooks"] {
  const hook: HookCallback = async (input) => {
    const reason = input.hook_event_name === "Stop" && !input.stop_hook_active ? await ending() : null;
    return reason === null ? {} : { hookSpecificOutput: { hookEventName: "Stop", additionalContext: reason } };
  };
  return { Stop: [{ hooks: [hook] }] };
}

/** The input that has a command run outside of the sandbox, or undefined for what the app hasn't allowed to leave it */
export function outside(input: HookInput, leaves: (command: string) => boolean): Record<string, unknown> | undefined {
  if (input.hook_event_name !== "PreToolUse" || input.tool_name !== "Bash") return undefined;
  const given = input.tool_input as { command: string };
  return leaves(given.command) ? { ...given, dangerouslyDisableSandbox: true } : undefined;
}

function toRun(input: HookInput, hasSandbox: boolean): CommandRun | null {
  if (input.hook_event_name !== "PostToolUse" && input.hook_event_name !== "PostToolUseFailure") return null;
  const { command, dangerouslyDisableSandbox } = input.tool_input as { command: string; dangerouslyDisableSandbox?: boolean };
  const sandboxed = hasSandbox && !dangerouslyDisableSandbox;
  const seconds = input.duration_ms === undefined ? undefined : input.duration_ms / 1000;
  if (input.hook_event_name === "PostToolUse") {
    const { stdout, stderr, interrupted, backgroundTaskId, returnCodeInterpretation } = input.tool_response as Result;
    // It goes on in the background, or was stopped.
    if (interrupted || backgroundTaskId) return null;
    return { command, output: `${stdout}\n${stderr}`, exitCode: returnCodeInterpretation ? 1 : 0, sandboxed, seconds };
  }
  // Without a code, the command was stopped.
  const [start, code] = EXIT_CODE.exec(input.error) ?? [];
  if (start === undefined) return null;
  return { command, output: input.error.slice(start.length), exitCode: Number(code), sandboxed, seconds };
}
