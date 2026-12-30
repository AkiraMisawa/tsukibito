import { createHash, randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { FileChange } from "../shared/chat.ts";
import type { Proposal, Unshared } from "../shared/sharing.ts";
import { readDifference, shorten } from "./difference.ts";
import { UserError } from "./errors.ts";
import { PROFILE, type Place } from "./experts.ts";
import { readIfExists, writeJson } from "./files.ts";
import type { Asking, GitCopy } from "./gitCopy.ts";
import { addedText, findPersonal } from "./personalText.ts";
import { addressIn, openPullRequest, readPullRequest } from "./pullRequests.ts";

/** What the repository had when it last came in. Everything here is compared with it. */
const SHARED = "refs/tsukibito/shared";
/** What the systems leave in folders */
const LITTER = [".DS_Store", "Thumbs.db", "desktop.ini"].map((name) => `--exclude=${name}`);

/** The rights and the hash of files by their path. null stands for a file that goes away. */
type Files = Record<string, string | null>;

/** The last proposal for an expert */
type Known = {
  proposal: Proposal;
  commit: string;
  /** What this computer had when it proposed them. Reviewers can change them afterwards. */
  files: Files;
  /** The commit that brought them to the main branch, as far as the server says */
  merged: string | null;
};

export type Choice = {
  /** What the user has seen */
  version: string;
  paths: string[];
};

/** Whether there is a password or key in what others would get */
type SecretCheck = (file: FileChange) => Promise<boolean>;

/** Brings files of experts to the others, as pull requests to the repository with the shared experts */
export class Proposals {
  readonly #git: GitCopy;

  constructor(git: GitCopy) {
    this.#git = git;
  }

  /** Lists what an expert has on this computer and the repository doesn't. */
  async compare(place: Place, hasSecret: SecretCheck): Promise<Unshared> {
    const id = basename(place.directory);
    const { base, tree } = await this.#read(place);
    const [changes, before, now] = await Promise.all([
      this.#changes(base, tree),
      this.#files(base, id),
      this.#files(tree, id),
    ]);
    const known = this.#known[id];
    const isKnown = `${id}/${PROFILE}` in before;
    return {
      version: versionOf(before, now),
      isKnown,
      files: await Promise.all(
        changes.map(async (change) => ({
          ...shorten(change),
          isProposed: known?.files[change.path] === (now[change.path] ?? null),
          isNeeded: !isKnown && !known?.proposal.opened && change.path === `${id}/${PROFILE}`,
          personal: findPersonal(textOf(change)),
          hasSecret: await hasSecret(change),
        })),
      ),
      proposal: known?.proposal ?? null,
    };
  }

  /** Publishes files that the user has chosen. `name` is the one of the expert. */
  async propose(
    place: Place,
    name: string,
    choice: Choice,
    hasSecret: SecretCheck,
    asking?: Asking,
  ): Promise<void> {
    const id = basename(place.directory);
    const { shared, base, tree } = await this.#read(place);
    const [theirs, now] = await Promise.all([this.#files(base, id), this.#files(tree, id)]);
    const paths = [...new Set([...Object.keys(theirs), ...Object.keys(now)])]
      .filter((path) => theirs[path] !== now[path] && choice.paths.includes(path))
      .sort();
    if (versionOf(theirs, now) !== choice.version || paths.length === 0) {
      throw new UserError("expert-changed", id, 409);
    }
    for (const change of await this.#changes(base, tree)) {
      if (paths.includes(change.path) && (await hasSecret(change))) {
        throw new UserError("file-has-secret", change.path);
      }
    }

    const before = await this.#open(id, asking);
    const isKnown = `${id}/${PROFILE}` in theirs;
    if (!isKnown && !before && !paths.includes(`${id}/${PROFILE}`)) {
      throw new UserError("expert-changed", id, 409);
    }
    const files = Object.fromEntries(paths.map((path) => [path, now[path] ?? null]));
    const title = `${isKnown ? "Update" : "Add"} ${name}`;
    const description = paths
      .map((path) => `- \`${path}\`${files[path] ? "" : " (removed)"}`)
      .join("\n");
    const start = before?.head ?? shared ?? (await this.#begin(asking));
    const commit = await this.#commit([start], files, `${title}\n\n${description}`);
    const branch = before?.proposal.branch ?? `tsukibito/${wordsOf(id)}-${randomUUID().slice(0, 8)}`;
    const { taken, answer } = await this.#git.push(branch, asking, commit);
    if (!taken) throw new UserError("not-proposed", answer);

    // Keeps the commit when Git tidies up.
    await this.#git.run(["update-ref", refOf(branch), commit]);
    const save = (proposal: Proposal) =>
      this.#save(id, { proposal, commit, files: { ...before?.files, ...files }, merged: null });
    if (before) return save(before.proposal);
    const { address, program } = this.#git;
    const draft = { address, branch, base: this.#git.branch, title, description };
    try {
      const { html_url: url } = await openPullRequest(draft, { ...asking, program });
      save({ branch, url, opened: true, reason: null });
    } catch (error) {
      // Not every server is a GitHub. The user can open it at the address that the server says.
      const { message: reason } = error as Error;
      save({ branch, url: addressIn(answer), opened: false, reason });
    }
  }

  /** Finds out what became of the pull requests. */
  async refresh(asking?: Asking): Promise<void> {
    const { address, program } = this.#git;
    for (const [id, known] of Object.entries(this.#known)) {
      if (known.merged) continue;
      const { branch } = known.proposal;
      // Without an answer, everything stays as it is.
      const found = await readPullRequest({ address, branch }, { ...asking, program }).catch(() => null);
      if (!found) continue;
      const { url, state, merged } = found;
      // The others don't want it like that. The user can propose the files again.
      if (state === "closed") await this.#forget(id);
      else this.#save(id, { ...known, proposal: { branch, url, opened: true, reason: null }, merged });
    }
  }

  /**
   * Before `news` come in: makes what was proposed the common beginning of both sides. So what the
   * others have changed before they merged it comes in, and what was noted here since then stays.
   * An own expert gets into the copy for that. Returns what to merge instead of `news`.
   */
  async settle(news: string, ownExperts: string): Promise<string> {
    let theirs = news;
    for (const [id, { commit, files }] of await this.#merged(news)) {
      const directory = join(ownExperts, id);
      if (existsSync(directory)) {
        const { tree } = await this.#read({ directory, shared: false }, "HEAD");
        const own = await this.#commitTree(tree, ["HEAD"], "Take over the own expert");
        await this.#git.run(["merge", "--quiet", "--ff-only", own]);
      } else if (!(await this.#isIn("HEAD", id))) {
        // The user has deleted it since. The others still have it.
        continue;
      }
      const proposed = await this.#commit([commit], files, "What was proposed");
      const merge = ["merge", "--quiet", "--no-verify", "--no-edit", "--strategy=ours"];
      await this.#git.runAsUser([...merge, proposed]);
      theirs = await this.#commit([theirs, proposed], {}, "What became of it");
    }
    return theirs;
  }

  /**
   * After `news` came in: everything is compared with them from now on. Returns the own experts
   * that are shared ones now.
   */
  async finish(news: string, ownExperts: string): Promise<string[]> {
    const merged = (await this.#merged(news)).map(([id]) => id);
    for (const id of merged) await this.#forget(id);
    await this.#git.run(["update-ref", SHARED, news]);
    return merged.filter((id) => existsSync(join(ownExperts, id)));
  }

  /** The proposals that have become a part of `news` */
  async #merged(news: string): Promise<[string, Known][]> {
    const merged: [string, Known][] = [];
    for (const [id, known] of Object.entries(this.#known)) {
      if (await this.#git.includes(known.merged ?? known.commit, news)) merged.push([id, known]);
    }
    return merged;
  }

  /** The pull request that can take more files, with what reviewers may have added to it */
  async #open(id: string, asking?: Asking): Promise<(Known & { head: string }) | null> {
    await this.refresh(asking);
    const known = this.#known[id];
    if (known?.merged) throw new UserError("proposal-merged", undefined, 409);
    if (!known?.proposal.opened) return null;
    const head = await this.#git.fetchBranch(known.proposal.branch, asking);
    return head ? { ...known, head } : null;
  }

  /** A pull request needs something to compare with, so an empty repository gets an empty commit. */
  async #begin(asking?: Asking): Promise<string> {
    const commit = await this.#commitTree(await this.#emptyTree(), [], "Begin");
    const { taken, answer } = await this.#git.push(this.#git.branch, asking, commit);
    // Someone may have just put something there. It has to come in first.
    if (!taken) throw new UserError("not-proposed", answer);
    await this.#git.run(["update-ref", SHARED, commit]);
    await this.#git.run(["merge", "--quiet", "--ff-only", commit]);
    return commit;
  }

  /**
   * Reads the folder of an expert into Git, without touching the copy. `shared` is the commit that it
   * is compared with, or null in an empty repository. `tree` is `base` with the folder.
   */
  async #read(
    { directory, shared: isShared }: Place,
    from = SHARED,
  ): Promise<{ shared: string | null; base: string; tree: string }> {
    const shared = await this.#git.find(from);
    const base = shared ?? (await this.#emptyTree());
    const parent = dirname(directory);
    const git = this.#git.at(parent);
    const folder = `:(literal)${basename(directory)}/`;
    const tree = await this.#withIndex(async (env) => {
      await git.run(["read-tree", base], { env });
      const changed = ["ls-files", "--modified", "--others", "--exclude-standard", ...LITTER];
      const files = (await git.list([...changed, "--", folder], { env }))
        // Repositories inside of the folder end with a slash.
        .filter((path) => !path.endsWith("/"))
        // An own expert never had the other files of the shared one. They don't go away.
        .filter((path) => isShared || existsSync(join(parent, path)));
      const input = [...new Set(files)].map((path) => `${path}\0`).join("");
      const add = ["update-index", "--add", "--remove", "--replace", "-z", "--stdin"];
      await git.run(add, { env, input });
      return git.run(["write-tree"], { env });
    });
    return { shared, base, tree: tree.trim() };
  }

  /** Makes a commit that changes only these files of its first parent. */
  async #commit(parents: string[], files: Files, message: string): Promise<string> {
    const tree = await this.#withIndex(async (env) => {
      await this.#git.run(["read-tree", parents[0]!], { env });
      const gone = `0 ${"0".repeat(parents[0]!.length)}`;
      const lines = Object.entries(files).map(([path, file]) => `${file ?? gone}\t${path}\0`);
      await this.#git.run(["update-index", "-z", "--index-info"], { env, input: lines.join("") });
      return this.#git.run(["write-tree"], { env });
    });
    return this.#commitTree(tree.trim(), parents, message);
  }

  async #commitTree(tree: string, parents: string[], message: string): Promise<string> {
    const args = ["commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent]), "-F", "-"];
    return (await this.#git.runAsUser(args, { input: message })).trim();
  }

  /** Gives `work` an index of its own, so that the one of the copy stays as it is. */
  async #withIndex<T>(work: (env: Asking["env"]) => Promise<T>): Promise<T> {
    const file = join(this.#git.gitDirectory, `tsukibito-index-${randomUUID()}`);
    try {
      return await work({ GIT_INDEX_FILE: file });
    } finally {
      rmSync(file, { force: true });
    }
  }

  /** The user chooses each path by itself, so a file that has moved is one that goes and one that comes. */
  #changes(from: string, to: string): Promise<FileChange[]> {
    return readDifference((args) => this.#git.read(args), from, to, true);
  }

  /** The files of an expert in a commit or tree */
  async #files(commit: string, id: string): Promise<Files> {
    const lines = await this.#git.list(["ls-tree", "-r", commit, "--", `${id}/`]);
    return Object.fromEntries(
      lines.map((line) => {
        const [about = "", path = ""] = line.split("\t");
        const [rights, , hash] = about.split(" ");
        return [path, `${rights} ${hash}`];
      }),
    );
  }

  async #isIn(commit: string, id: string): Promise<boolean> {
    return `${id}/${PROFILE}` in (await this.#files(commit, id));
  }

  async #emptyTree(): Promise<string> {
    return (await this.#git.run(["hash-object", "-t", "tree", "-w", "--stdin"])).trim();
  }

  /** The proposals by the id of the expert */
  get #known(): Record<string, Known> {
    return JSON.parse(readIfExists(this.#file) ?? "{}");
  }

  #save(id: string, known: Known): void {
    writeJson(this.#file, { ...this.#known, [id]: known });
  }

  async #forget(id: string): Promise<void> {
    const { [id]: known, ...others } = this.#known;
    writeJson(this.#file, others);
    if (known) await this.#git.run(["update-ref", "-d", refOf(known.proposal.branch)]);
  }

  get #file(): string {
    return join(this.#git.gitDirectory, "tsukibito-proposals.json");
  }
}

const refOf = (branch: string) => `refs/tsukibito/proposed/${branch}`;

/** The folder of an expert can have any name, a branch can't. */
const wordsOf = (id: string) =>
  id.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "expert";

/** Stands for the files of an expert on both sides. What happens to other experts doesn't matter. */
const versionOf = (...sides: Files[]) =>
  createHash("sha256").update(JSON.stringify(sides)).digest("hex");

const textOf = ({ path, content }: FileChange) => `${path}\n${addedText(content ?? "")}`;
