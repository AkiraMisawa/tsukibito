import { homedir } from "node:os";
import type { CommandRun } from "./engine.ts";
import { whereRun, type OpenCopy } from "./openCopies.ts";
import { hidesResult } from "./testRuns.ts";

/** Characters at the end of an output, where the reason stands */
const REASON_LENGTH = 10_000;
/** What programs say when they mustn't, or don't reach anybody */
const STOPPED =
  /\b(?:EPERM|EACCES|EROFS|ENOTFOUND|EAI_AGAIN)\b|not permitted|permission denied|read-only file system|could not resolve|name resolution|name or service not known|blocked by|tunnel failed/i;
/** What is hidden looks as if it weren't there. Node.js also says so of a folder that it can't make. */
const MISSING = /ENOENT|no such file|cannot find|not found/i;
const NOT_MADE = /ENOENT.*, mkdir '/;
/** How a shell says that it couldn't start a program */
const NOT_STARTED = [126, 127];
/** Commands that are there to test something */
export const TESTS = /\b(?:tests?|specs?|check|lint|typecheck|verify|pytest|jest|vitest|tox)\b/i;
/** A command with one of these does nothing. */
export const ONLY_SHOWS = /\s--?(?:h|help|version|dry-run)\b/;

/** Commands that only look at something. What they show can be the reason, but it isn't what was wanted. */
const ONLY_READS =
  /^(?:\(?\s*)?(?:cat|cd|diff|echo|env(?=\s*$)|file|find|grep|head|less|ls|printenv|pwd|readlink|rg|sed -n|stat|tail|test|type|wc|which|git (?:-[cC] \S+ |-\S+ )*(?:branch|check-ignore|diff|log|ls-files|show|status))\b/;

type Command = { place: string; command: string };

/**
 * What the sandbox has stopped during a reply, as long as nothing else has done its work, and tests
 * that failed without a word. An expert doesn't end its answer with that before it has looked for
 * the cause.
 */
export class Unsolved {
  readonly #commands = new Map<string, Command[]>();

  /** Called when a command has ended. */
  note(chatId: string, run: CommandRun, copies: OpenCopy[]): void {
    const found = whereRun(run.command, copies);
    if (!found || ONLY_SHOWS.test(found.command)) return;
    const { command, copy } = found;
    const mayBeStopped = (run.exitCode !== 0 || hidesResult(run.command, copies)) && isStopped(run, copy);
    const isSilent = run.exitCode !== 0 && TESTS.test(command) && !onlyReads(command) && saysNothing(run.output);
    if (run.sandboxed && (mayBeStopped || isSilent)) this.stopped(chatId, run.command, copies);
    else if (run.exitCode === 0) this.#keep(chatId, (one) => one.place !== copy.place || !isDoneBy(command, one.command));
  }

  /** Called when the sandbox has stopped a command. */
  stopped(chatId: string, command: string, copies: OpenCopy[]): void {
    const found = whereRun(command, copies);
    if (!found) return;
    const { command: text, copy: { place } } = found;
    this.#keep(chatId, (one) => one.place !== place || one.command !== text);
    this.#commands.get(chatId)!.push({ place, command: text });
  }

  /** Called when the user has seen how a change to a repository was tested. */
  settle(chatId: string, place: string): void {
    this.#keep(chatId, (one) => one.place !== place);
  }

  /** Whether there are any. */
  has(chatId: string): boolean {
    return (this.#commands.get(chatId) ?? []).length > 0;
  }

  /** Returns them and forgets them. Also for when a conversation begins with something else. */
  take(chatId: string): string[] {
    const commands = this.#commands.get(chatId) ?? [];
    this.#commands.delete(chatId);
    return commands.map(({ command }) => command);
  }

  #keep(chatId: string, isLeft: (one: Command) => boolean): void {
    this.#commands.set(chatId, (this.#commands.get(chatId) ?? []).filter(isLeft));
  }
}

/** What an expert hears if the user doesn't let a command leave the sandbox that has stopped it */
export const LESS = "ask_for_access can still open a single folder or site to the commands inside it, if that is what was missing.";

/** What an expert hears that is about to end its answer without them */
export function describeUnsolved(commands: string[]): string {
  return `These didn't work, perhaps because of the sandbox, and nothing has done their work since:
${commands.map((command) => `- ${command}`).join("\n")}
Don't leave it at that. Find out what exactly was missing: read the whole output, look at what the command needs, and test the likely causes one by one. Then look for another way inside the sandbox, or get it with ask_for_access. After that, give your whole answer again. If nothing helps or the request doesn't need them, say in it what you have ruled out.`;
}

/** What npm says before it starts a command, and Node.js about npm in the sandbox of Copilot */
const NOTHING = /^(?:> |npm (?:ERR!|error)\b|\(node:\d+\) .*Warning: |\(Use `node --trace-)|^\s*$/;

function saysNothing(output: string): boolean {
  return output.split("\n").every((line) => NOTHING.test(line));
}

/** Whether a command that ended well makes up for one that was stopped */
function isDoneBy(command: string, stopped: string): boolean {
  if (doesTheSame(command, stopped)) return true;
  return TESTS.test(stopped) ? TESTS.test(command) : !onlyReads(command);
}

function onlyReads(command: string): boolean {
  return command.split(/&&|\|\|?|;|\n/).every((part) => ONLY_READS.test(part.trim()));
}

export function isStopped({ output, exitCode }: CommandRun, { directory }: OpenCopy): boolean {
  if (NOT_STARTED.includes(exitCode)) return true;
  // Something in the copy can be missing or closed for many other reasons.
  const lines = output.slice(-REASON_LENGTH).split("\n").filter((line) => !line.includes(directory));
  return lines.some((line) => STOPPED.test(line) || NOT_MADE.test(line) || (MISSING.test(line) && line.includes(homedir())));
}

/** Whether a command does what the other one was meant to do, perhaps with other options, folders or variables */
export function doesTheSame(command: string, other: string): boolean {
  const words = wordsOf(command);
  let from = 0;
  return wordsOf(other).every((word) => {
    from = words.indexOf(word, from) + 1;
    return from > 0;
  });
}

function wordsOf(command: string): string[] {
  const words = command.replace(/["']/g, "").split(/\s+/).filter((word) => !/^(?:\w+=|-)/.test(word));
  return words.flatMap((word, index) => {
    if (!/^[~$/]/.test(word)) return word;
    // Another place for the same program, or for what it writes
    return index === 0 ? word.slice(word.lastIndexOf("/") + 1) : [];
  });
}
