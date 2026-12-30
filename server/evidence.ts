import type { EvidenceDetails, Evidence, Ran } from "../shared/conditions.ts";
import type { Agent } from "./agent.ts";
import type { ComparedCopy } from "./copyWatch.ts";
import { describeProblem } from "./testRuns.ts";
import { findPictures, keepPicture } from "./trials.ts";

type Named = {
  holds: boolean;
  /** What whoever works on it says about it */
  said: string;
  /** Commands that have run, and the numbers of pictures of the web app */
  commands: string[];
  pictures: number[];
};

/**
 * Keeps what shows whether a condition holds: not what somebody says about commands and pictures,
 * but what the app has seen of them itself. Fails if that says nothing about the files as they are.
 */
export async function keepEvidence(agent: Agent, chatId: string, { holds, said, commands, pictures }: Named): Promise<Evidence> {
  if (commands.length + pictures.length === 0) {
    throw new Error("Words alone show nothing. Name commands that you ran, or pictures that you got from use_browser");
  }
  const copies = await agent.compareCopies(chatId);
  const { found, changedAt } = agent.findRuns(chatId, commands, copies);
  const seen = findPictures(agent, chatId, pictures);
  // A command can show that something doesn't hold however it ended, but not if it didn't run on these files.
  const says = holds ? ["passed"] : ["passed", "failed", "hidden", "empty", "no-test"];
  const problems = [
    ...found.flatMap(({ tried }) => (says.includes(tried.result) ? [] : (describeProblem(tried) ?? []))),
    ...[...seen].filter(([, { at }]) => at < changedAt).map(([number]) => `- picture ${number}: is from before the last change of the files`),
  ];
  if (problems.length > 0) {
    throw new Error(`This doesn't show ${holds ? "that it holds" : "anything about the files as they are"}:\n${problems.join("\n")}`);
  }

  const ran = found.flatMap(({ run }): Ran[] => (run ? [withoutSecrets(agent, run)] : []));
  const details: EvidenceDetails = { ran, pictures: [...seen.values()].map((picture) => keepPicture(agent, chatId, picture)) };
  const times = [...ran.map(({ endedAt }) => endedAt), ...[...seen.values()].map(({ at }) => at)];
  return {
    id: `${chatId}/${agent.evidence.save(chatId, details)}`,
    holds,
    said,
    at: new Date(Math.max(...times)).toISOString(),
    files: treesOf(copies),
  };
}

/** The files that it is about. See `Evidence` */
export const treesOf = (copies: ComparedCopy[]): Evidence["files"] =>
  Object.fromEntries(copies.map(({ repository, tree }) => [repository, tree]));

/** Evidence stays, so nothing secret that a command has written may. */
function withoutSecrets(agent: Agent, run: Ran): Ran {
  const clean = (text: string) => agent.secrets.withoutSecrets(text);
  return { ...run, command: clean(run.command), output: clean(run.output) };
}
