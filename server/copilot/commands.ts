import type { SessionHooks } from "@microsoft/copilot-sdk";
import type { CommandRun } from "../engine.ts";

/** What the SDK adds when it takes the sandbox for the cause. The model gives up because of it. */
const SDK_NOTE = /\n?<this failure may be caused by the active sandbox policy[^>]*>/;
/** What it adds to each output for the model. The app gets the exit code by itself, and the output as the command wrote it. */
const SDK_ENDING = /\n?<shellId: \S+ completed with exit code \d+>\s*$/;
const NOTE =
  "<The sandbox may have stopped this. Find out what was missing, and look for a way that stays inside it. If there is none, use ask_for_access if you have it, or say in your answer what is missing>";

type AfterTool = NonNullable<SessionHooks["onPostToolUse"]>;

/** What the types of the SDK leave out of a result. `contents` names a command that has ended. */
type Details = {
  contents?: { type: string; exitCode: number }[];
  structuredContent?: { shellId?: string };
  toolTelemetry?: { properties?: { sandboxApplied?: string } };
};

/**
 * Tells the app about every command that has ended, and the model what the app says to it. `begin`
 * is for those that start without a question, so that the app knows how long they take.
 */
export function commandHooks(afterCommand: (run: CommandRun) => Promise<string | null>): {
  begin: (toolCallId: string | undefined) => void;
  onPostToolUse: AfterTool;
} {
  /** Commands that go on in the background, by the id that reads their output */
  const running = new Map<string, Pick<CommandRun, "command" | "sandboxed"> & { begunAt?: number }>();
  const begun = new Map<string | undefined, number>();

  const onPostToolUse: AfterTool = async ({ toolArgs, toolResult, toolCallId }) => {
    const begunAt = begun.get(toolCallId);
    begun.delete(toolCallId);
    const { contents, structuredContent, toolTelemetry } = toolResult as Details;
    const { shellId } = structuredContent ?? {};
    if (shellId === undefined) return;
    const given = (toolArgs as { command?: string }).command;
    const sandboxed = toolTelemetry?.properties?.sandboxApplied === "true";
    const started = given === undefined ? running.get(shellId) : { command: given, sandboxed, begunAt };
    if (started === undefined) return;
    const ended = contents?.find(({ type }) => type === "shell_exit");
    if (!ended) return void running.set(shellId, started);
    running.delete(shellId);

    const text = toolResult.textResultForLlm;
    const output = text.replace(SDK_NOTE, "");
    const { command, begunAt: since } = started;
    const seconds = since === undefined ? undefined : (Date.now() - since) / 1000;
    const written = output.replace(SDK_ENDING, "");
    const run = { command, sandboxed: started.sandboxed, output: written, exitCode: ended.exitCode, seconds };
    const note = (await afterCommand(run)) ?? (output === text ? null : NOTE);
    return note === null ? undefined : { modifiedResult: { ...toolResult, textResultForLlm: `${output}\n${note}` } };
  };
  return { begin: (toolCallId) => void begun.set(toolCallId, Date.now()), onPostToolUse };
}
