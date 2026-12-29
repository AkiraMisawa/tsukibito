import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative } from "node:path";
import type { Question } from "../shared/chat.ts";
import { toSite } from "../shared/permissions.ts";
import { expandHome } from "./files.ts";
import { placesOfKeys } from "./homeFolder.ts";
import { inCopy, type OpenCopy } from "./openCopies.ts";
import { isInside, isLocal } from "./permissions.ts";
import { SHARED_PLACES, withoutLinks } from "./sandbox.ts";
import { isSecretFile } from "./secretText.ts";

/**
 * Why commands never get to read a folder or a file, whatever an expert says and the user answers.
 * null if the user can be asked. `path` is without links, and `closed` is what the settings close,
 * and the folder of the app.
 */
export function whyClosed(path: string, closed: string[]): string | null {
  if (!existsSync(path)) return "There is no such folder or file.";
  const home = withoutLinks(homedir());
  const route = relative(home, path);
  const isWide = isInside(home, path) || SHARED_PLACES.includes(route) || /^\.[^.\\/][^\\/]*$/.test(route);
  if (isWide && statSync(path).isDirectory()) return "That holds much more than the work needs. Name the folder in it that does.";
  const isPrivate = isSecretFile(path) || [...placesOfKeys(), ...closed].some((one) => isInside(path, one) || isInside(one, path));
  return isPrivate ? "That stays closed: it can hold keys, sign-ins or data of the app, or the user has closed it in the settings." : null;
}

/** What an expert asks for, for the commands in one of its copies */
export type Wanted = {
  kind: "folder" | "site" | "command";
  /** A path, the name of a site, or a command as it runs in the folder of the copy */
  target: string;
  /** The one of its repository */
  place: string;
  /** Why, in the words of the expert */
  said: string;
};

/** Throws why the user isn't asked for that. `commands` are the latest ones. */
export function toQuestion(wanted: Wanted, copies: OpenCopy[], commands: string[], closed: string[]): AccessQuestion {
  const { kind, target, place, said } = wanted;
  const copy = copies.find((one) => one.place === place);
  if (!copy) throw new Error("Get a copy with open_repository first.");
  const about = { repository: toRepository(copy), said };
  if (kind === "command") {
    const command = inCopy(target, [copy]) ? target : `cd "${copy.directory}" && ${target}`;
    return { ...withRepository({ kind, command }, [copy]), said };
  }
  if (kind === "site") {
    const site = toSite(target);
    if (!site || site.includes("*")) throw new Error("Name one site, such as registry.npmjs.org.");
    if (isLocal(site)) throw new Error("Not for servers on this computer. Start yours in the same command.");
    return { kind: "network", site, commands, ...about };
  }
  const written = expandHome(target);
  if (!isAbsolute(written)) throw new Error("Give the full path.");
  const path = withoutLinks(written);
  const reason = whyClosed(path, closed);
  if (reason) throw new Error(reason);
  return { kind, path, isFile: statSync(path).isFile(), commands, ...about };
}

export type AccessQuestion = Extract<Question, { kind: "folder" | "network" | "command" }>;

/** Adds the repository that a command works on, or the commands that want to reach something. */
export function withRepository<T extends AccessQuestion>(question: T, copies: OpenCopy[]): T {
  if (question.kind === "command") {
    const found = inCopy(question.command, copies);
    return found ? { ...question, repository: toRepository(found.copy), inCopy: found.command } : question;
  }
  const [only, ...others] = copies;
  const copy = others.length === 0 ? only : inCopy(question.commands.at(-1) ?? "", copies)?.copy;
  return copy ? { ...question, repository: toRepository(copy) } : question;
}

const toRepository = ({ name, place }: OpenCopy) => ({ name, place });
