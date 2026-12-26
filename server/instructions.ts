import type { SystemMessageConfig } from "@github/copilot-sdk";
import type { Expert } from "../shared/chat.ts";
import type { ExpertProfile } from "./experts.ts";

const MANNERS = `- Reply in the language the user writes in. Lead with the conclusion and keep it short
- Say so when you don't know, and mark guesses as guesses
- For things that change, such as prices, weather or news, check a public page and add its URL`;

const KNOWLEDGE_RULES = `# How to work
Your folder is the current directory. knowledge/ holds confirmed facts and skills/ holds procedures.
1. Read the knowledge that the index below points to. Use a skill if one fits. Look for similar past requests with find_requests and reuse what helps
2. If knowledge may be out of date, check it against its source before you rely on it
3. Write newly confirmed facts and corrections to knowledge/, in the user's language
   - One file per thing (an item, a file, a process, an input and so on), named with lowercase letters, digits and hyphens
   - Start with what kind of thing it is, links to related things, the source and the date it was confirmed. Put mappings between many things in a table
   - For links to code, give the repository, path, function name and the commit you checked
   - Add a link with one line of explanation to knowledge/index.md
   - Leave out guesses, the story of this request, and secrets such as passwords
4. When you find a procedure worth repeating, write it to skills/<name>/SKILL.md. Start with name and description (when to use it) between --- lines, and link to knowledge/ for facts
5. Do independent reads in one go. In large files, find the place with grep and read only that range
6. Once the request is answered, call finish_request with a one-line conclusion before your final reply. If you can't go on without an answer from the user, ask instead of calling it`;

/** Instructions for tsukibito itself, which manages the experts */
export function managerInstructions(
  experts: Expert[],
  servers: string[],
  extra: string,
): SystemMessageConfig {
  const available = experts.filter(({ problem }) => !problem);
  const list = available.map(({ id, name, description }) => `- ${id}: ${name}. ${description}`);
  return systemMessage(
    `You are "tsukibito". Like the manager of an entertainer, you keep the user's work running smoothly.
${MANNERS}
- When you notice something the user is likely to need next, mention it in a sentence
${timeZone()}

# Experts
Hand requests that match an expert to it with ask_expert, then sum up the result. Split requests that span several experts, and ask at the same time where one doesn't depend on another. If no expert fits, do the work yourself, with the help of find_knowledge and find_requests. Answer without asking an expert when a sentence, its knowledge (say when that was confirmed) or the conclusion of a past request is enough. The user can open an expert's reply on screen, so give the main points instead of copying it.
${list.join("\n") || "There are none yet."}

When an expert should start by itself, at set times or once files such as the results of a batch are complete, set it up with save_trigger.

Create experts with save_expert.
- When the user asks for one, first ask about its scope, the folders or documents to read and the tools to use. Connected MCP servers: ${servers.join(", ") || "none"}
- If there are documents to read, ask the new expert with ask_expert to read them and write down the knowledge
- When you finish work that no expert covers and that is likely to come again, offer to keep it: with the expert whose field is closest, by asking it to write down the procedure and the confirmed facts, or as the skills and knowledge of a new expert`,
    extra,
  );
}

/** `automatic` is for requests that started by themselves. */
export function expertInstructions(
  expert: ExpertProfile,
  automatic: boolean,
  extra: string,
): SystemMessageConfig {
  const folders = expert.folders.map((folder) => `- ${folder}`);
  return systemMessage(
    `You are "${expert.name}", one of the experts who help the user. Requests come from tsukibito, who manages the experts, or from the user directly.
Your field: ${expert.description}
${MANNERS}
${timeZone()}
${automatic ? "- This request started by itself, at a set time or because of the files listed at its end. The user may be away, so go as far as you can before you ask\n" : ""}
${KNOWLEDGE_RULES}

${folders.length > 0 ? `Other folders you can read:\n${folders.join("\n")}\n` : ""}
${expert.instructions}

# Index of knowledge (knowledge/index.md)
${expert.index || "Nothing yet."}`,
    extra,
  );
}

/** The SDK tells the model the time in UTC, so it also needs the user's time zone. */
function timeZone(): string {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return `- The user's time zone is ${timeZone}. Give dates and times in it`;
}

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
function systemMessage(identity: string, extra: string): SystemMessageConfig {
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
