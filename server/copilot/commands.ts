import type { SessionHooks } from "@microsoft/copilot-sdk";
import type { CommandRun } from "../engine.ts";

/** What the SDK adds when it takes the sandbox for the cause. The model gives up because of it. */
const SDK_NOTE = /\n?<this failure may be caused by the active sandbox policy[^>]*>/;
const NOTE =
  "<The sandbox may have stopped this. Find out what was missing, and look for a way that stays inside it. If there is none, use ask_for_access if you have it, or say in your answer what is missing>";

type AfterTool = NonNullable<SessionHooks["onPostToolUse"]>;

/** What the types of the SDK leave out of a result. `contents` names a command that has ended. */
type Details = {
  contents?: { type: string; exitCode: number }[];
  structuredContent?: { shellId?: string };
  toolTelemetry?: { properties?: { sandboxApplied?: string } };
};

/** Tells the app about every command that has ended, and the model what the app says to it. */
export function commandHook(afterCommand: (run: CommandRun) => Promise<string | null>): AfterTool {
  /** Commands that go on in the background, by the id that reads their output */
  const running = new Map<string, Pick<CommandRun, "command" | "sandboxed">>();

  return async ({ toolArgs, toolResult }) => {
    const { contents, structuredContent, toolTelemetry } = toolResult as Details;
    const { shellId } = structuredContent ?? {};
    if (shellId === undefined) return;
    const given = (toolArgs as { command?: string }).command;
    const sandboxed = toolTelemetry?.properties?.sandboxApplied === "true";
    const started = given === undefined ? running.get(shellId) : { command: given, sandboxed };
    if (started === undefined) return;
    const ended = contents?.find(({ type }) => type === "shell_exit");
    if (!ended) return void running.set(shellId, started);
    running.delete(shellId);

    const text = toolResult.textResultForLlm;
    const output = text.replace(SDK_NOTE, "");
    const note = (await afterCommand({ ...started, output, exitCode: ended.exitCode })) ?? (output === text ? null : NOTE);
    return note === null ? undefined : { modifiedResult: { ...toolResult, textResultForLlm: `${output}\n${note}` } };
  };
}
