import type { SystemMessageConfig } from "@microsoft/copilot-sdk";

/** Parts of the SDK's instructions that this app has no use for. They would be sent every time */
const UNUSED_BLOCKS = [
  // About tools we don't offer, and usage that the tool descriptions already cover
  "gh_cli_preference",
  "code_search_tools",
  "view",
  "edit",
  "grep",
  "rg",
  "tool_use_guidelines",
  // Asks for frequent progress updates, and to go ahead without asking
  "user_updates_spec",
  "preamble_messages",
  "solution_persistence",
  "autonomy_and_persistence",
  // About code: to write in ASCII, for example, while an expert writes in the user's language
  "editing_constraints",
  "exploration_and_reading_files",
  // About features we don't use
  "system_notifications",
  "session_context",
  "subagent_usage",
];
const UNUSED = new RegExp(`<(${UNUSED_BLOCKS.join("|")})>.*?</\\1>\\s*`, "gs");
/** Repeats the descriptions of the tools for commands, except for the part about safety */
const COMMANDS = /<(bash|powershell)>.*?<\/\1>/gs;
const COMMAND_SAFETY = /<shell_security>.*?<\/shell_security>/s;

/** The SDK's instructions are for coding. We keep only safety and the list of skills. */
export function systemMessage(identity: string, extra: string): SystemMessageConfig {
  const remove = { action: "remove" } as const;
  const trim = {
    action: (content: string) =>
      content
        .replace(UNUSED, "")
        .replace(COMMANDS, (block) => COMMAND_SAFETY.exec(block)?.[0] ?? ""),
  };
  return {
    mode: "customize",
    sections: {
      identity: { action: "replace", content: identity },
      tone: remove,
      tool_efficiency: remove,
      environment_context: remove,
      code_change_rules: remove,
      guidelines: remove,
      tool_instructions: trim,
      runtime_instructions: trim,
      last_instructions: remove,
    },
    ...(extra && { content: extra }),
  };
}
