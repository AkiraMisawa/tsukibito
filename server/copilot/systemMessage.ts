import type { SystemMessageConfig } from "@github/copilot-sdk";

/** Parts of the SDK's instructions that this app has no use for. They would be sent every time */
const UNUSED_BLOCKS = [
  // About tools we don't offer, and usage that the tool descriptions already cover
  "gh_cli_preference",
  "code_search_tools",
  "view",
  "edit",
  "grep",
  // Asks for frequent progress updates, and to go ahead without asking
  "user_updates_spec",
  "solution_persistence",
  // About features we don't use
  "system_notifications",
  "session_context",
];
const UNUSED = new RegExp(`<(${UNUSED_BLOCKS.join("|")})>.*?</\\1>\\s*`, "gs");

/** The SDK's instructions are for coding. We keep only safety and the list of skills. */
export function systemMessage(identity: string, extra: string): SystemMessageConfig {
  const remove = { action: "remove" } as const;
  const trim = { action: (content: string) => content.replace(UNUSED, "") };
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
