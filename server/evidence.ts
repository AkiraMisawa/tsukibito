import { isWanted, standingOf, type Condition, type Evidence, type EvidenceDetails, type Ran, type Verification } from "../shared/conditions.ts";
import type { KnownWay } from "../shared/knownWays.ts";
import type { Agent } from "./agent.ts";
import type { ComparedCopy } from "./copyWatch.ts";
import { describeProblem, needsConditions } from "./testRuns.ts";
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

/**
 * How the conditions stand for a change to these files, for the user to decide about it. `left` is
 * what else nobody has verified, in the words of whoever has made it.
 */
export async function lookAtConditions(agent: Agent, chatId: string, paths: string[], left?: string): Promise<Verification> {
  if (!needsConditions(paths)) return { needed: false, conditions: [], dropped: [] };
  await agent.compareCopies(chatId);
  const all = agent.conditions.current(chatId)?.conditions ?? [];
  const conditions = all.filter(isWanted).map((condition) => ({ ...condition, evidence: condition.evidence?.slice(-1) }));
  const times = ranFor(agent, conditions).map(({ seconds }) => seconds);
  return {
    needed: true,
    conditions,
    dropped: all.filter((condition) => !isWanted(condition)).map(({ what }) => what),
    ...(times.length > 0 && times.every((time) => time !== undefined) && { seconds: times.reduce((sum, time) => sum + time, 0) }),
    ...(left && { left }),
  };
}

/** The commands that show how these conditions stand for the files as they are, each once */
export function ranFor(agent: Agent, conditions: Condition[]): Ran[] {
  const all = conditions.flatMap(({ evidence }) => {
    const { id, outdated } = evidence?.at(-1) ?? {};
    const [chat, details] = id?.split("/") ?? [];
    return (details && !outdated && agent.evidence.read(chat!, details)?.ran) || [];
  });
  return [...new Map(all.map((ran) => [`${ran.endedAt} ${ran.command}`, ran])).values()];
}

/** How those conditions were verified that hold, with what ran in the copy of this repository. The user's own look is no way for others. */
export function waysOf(agent: Agent, conditions: Condition[], repository: string): Pick<KnownWay, "what" | "how" | "commands" | "isUsersWay">[] {
  return conditions.flatMap((condition) => {
    const { what, how, isUsersWay, evidence } = condition;
    if (!how || standingOf(condition) !== "verified" || evidence!.at(-1)!.byUser) return [];
    const ran = ranFor(agent, [condition]);
    if (ran.some((one) => one.in !== undefined && one.in !== repository)) return [];
    return { what, how, commands: ran.map(({ command }) => command), ...(isUsersWay && { isUsersWay }) };
  });
}

/** The files that it is about. See `Evidence` */
export const treesOf = (copies: ComparedCopy[]): Evidence["files"] =>
  Object.fromEntries(copies.map(({ repository, tree }) => [repository, tree]));

/** Evidence stays, so nothing secret that a command has written may. */
function withoutSecrets(agent: Agent, run: Ran): Ran {
  const clean = (text: string) => agent.secrets.withoutSecrets(text);
  return { ...run, command: clean(run.command), output: clean(run.output) };
}
