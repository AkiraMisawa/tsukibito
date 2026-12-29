import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { ConfigFile } from "../shared/config.ts";
import type { Unmerged } from "../shared/sharing.ts";
import { changeSetting, configPath, parseConfig, readConfigText, readValues } from "./configFile.ts";
import { UserError } from "./errors.ts";
import { readIfExists, writeJson, writeText } from "./files.ts";
import { GLOSSARY, mergeGlossaries } from "./glossary.ts";
import { type Asking, GitCopy, OWN_BRANCH, type News } from "./gitCopy.ts";
import { openPullRequest } from "./pullRequests.ts";
import { comparePage, isPublic } from "./repositoryOnWeb.ts";
import { findSecret } from "./secrets.ts";
import { STANDARDS } from "./standards.ts";
import type { Copy } from "./sync.ts";

const SETTINGS = "config.json";
const EXPERTS = "experts";
/** The files that are saved, and what the user calls them */
const NAMES: Record<string, string> = { [SETTINGS]: "settings", [GLOSSARY]: "glossary" };
const FILES = Object.keys(NAMES);
/** The folders that are saved */
const FOLDERS = [EXPERTS, STANDARDS];
/** What the systems leave in folders */
const LITTER = [".DS_Store", "Thumbs.db", "desktop.ini"];

const NAMES_IN_TITLE = 3;
const DESCRIPTION =
  "tsukibito saves your settings, your own experts, your standards and your glossary to this branch. What it saves until you merge gets into this pull request, too.";

/** What the user calls the things that files belong to */
const namesOf = (files: string[]) => [
  ...new Set(
    files.map((file) => NAMES[file] ?? file.split("/")[1]?.replace(/\.md$/, "") ?? file),
  ),
];

type Place = {
  /** The folder of the app, with the settings, the experts and much that must not leave it */
  home: string;
  address: string;
  /** How the settings name the repository */
  name: string;
  /** Where Git keeps its own files. Not in `.git`, or agents would take the folder for a project */
  gitDirectory: string;
  program?: string;
};

/** What came of asking for a pull request */
type Asked = {
  /** What was saved at that time */
  commit: string;
  url: string | null;
  reason: string | null;
};

/**
 * The settings, own experts, standards and glossary of the user, which have a repository of their own. All computers of
 * the user save to one branch and take in what the others saved there. The user merges it.
 */
export class PersonalCopy implements Copy {
  readonly #place: Place;
  readonly #git: GitCopy;

  constructor(place: Place) {
    this.#place = place;
    this.#git = new GitCopy({ ...place, directory: place.home });
  }

  get updatedAt(): string | null {
    return this.#git.updatedAt;
  }

  /** Where the files are that the repository has replaced, until the user deletes them */
  get replaced(): string | null {
    const directory = this.#note("replaced");
    return directory && existsSync(directory) ? directory : null;
  }

  /** Where to merge what was saved, or null if there is nothing */
  get unmerged(): Unmerged | null {
    const branch = this.#note("unmerged");
    if (!branch) return null;
    const { url = null, reason = null } = this.#asked ?? {};
    if (url) return { url, opened: true, reason: null };
    const page = comparePage(this.#place.address, branch, OWN_BRANCH);
    return page === null ? null : { url: page, opened: false, reason };
  }

  async fetch(asking?: Asking): Promise<News> {
    if (await isPublic(this.#place.address, asking?.signal)) throw new UserError("repository-public");
    return this.#git.fetch(asking);
  }

  async changesFiles({ commit, own }: News): Promise<boolean> {
    if (this.#git.isMerging || existsSync(this.#away)) return true;
    for (const news of [commit, own]) if (news && !(await this.#git.includes(news))) return true;
    return false;
  }

  async takeIn(latest: News): Promise<void> {
    const { commit, own } = latest;
    // They say what must not be saved, so nothing is while there is a mistake in them.
    parseConfig(readConfigText(this.#place.home));
    // The user may have changed their mind in the meantime.
    if (this.#settings!.personalRepository !== this.#place.name) return;
    await this.#git.giveUpMerge();
    this.#bringBack();
    await this.#leaveOutTheRest();
    const news = [own, commit].filter((found) => found !== null);
    if (news[0] && !(await this.#git.find("HEAD"))) await this.#adopt(news[0]);
    await this.#save();
    for (const found of news) {
      if (await this.#git.includes(found)) continue;
      // Settings that were not saved would be in the way.
      this.#checkSecrets();
      await this.#merge(found);
    }
    this.#keepRepository();
    await this.#save();
    this.#git.markUpdated(latest);
  }

  async send(news: News, asking?: Asking): Promise<boolean> {
    const head = await this.#git.find("HEAD");
    if (!head) return true;
    // The first branch of a repository is the one that counts, so it can't be the app's own.
    const isEmpty = !news.commit && !news.own;
    const isMerged = await this.#isSame(head, news.commit);
    const known = news.own ?? (isMerged ? head : null);
    if (head !== known) {
      const { taken, late, answer } = await this.#git.push(isEmpty ? news.branch : OWN_BRANCH, asking);
      if (late) return false;
      if (!taken) throw new UserError("not-sent", answer);
    }
    writeFileSync(this.#noteFile("unmerged"), isEmpty || isMerged ? "" : news.branch);
    if (news.commit && !isMerged) await this.#propose(news.commit, head, news.branch, asking);
    // Everything else is safe by now.
    this.#checkSecrets();
    return true;
  }

  /**
   * Opens a pull request, or finds the one that is open. What is saved later gets into it by itself.
   * If the user closes it, the next one comes with the next change.
   */
  async #propose(main: string, head: string, base: string, asking?: Asking): Promise<void> {
    if (this.#asked?.url && this.#asked.commit === head) return;
    const files = await this.#git.list(["diff", "--name-only", "--no-renames", main, head]);
    const names = namesOf(files);
    const more = names.length - NAMES_IN_TITLE;
    const title = `Update ${names.slice(0, NAMES_IN_TITLE).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
    const { address, program } = this.#place;
    const draft = { address, branch: OWN_BRANCH, base, title, description: DESCRIPTION };
    const answer = await openPullRequest(draft, { ...asking, program }).then(
      ({ html_url: url }) => ({ url, reason: null }),
      // Not every server is a GitHub. The files are safe on the branch.
      ({ message: reason }: Error) => ({ url: null, reason }),
    );
    writeJson(this.#noteFile("pull-request"), { commit: head, ...answer } satisfies Asked);
  }

  get #asked(): Asked | null {
    return JSON.parse(this.#note("pull-request") ?? "null");
  }

  #checkSecrets(): void {
    const secret = findSecret(this.#settings ?? {});
    if (secret) throw new UserError("settings-have-secret", secret);
  }

  /** The settings, or null while there is a mistake in the file */
  get #settings(): ConfigFile | null {
    const text = readConfigText(this.#place.home);
    try {
      parseConfig(text);
    } catch {
      return null;
    }
    return readValues(text);
  }

  /** The folder also has conversations and sign-ins, and the repository can have other files. */
  async #leaveOutTheRest(): Promise<void> {
    const { gitDirectory } = this.#git;
    const write = (name: string, lines: string[]) =>
      writeFileSync(join(gitDirectory, "info", name), `${lines.join("\n")}\n`);
    const stay = this.#stayHere().map((id) => `/${EXPERTS}/${id.replace(/[\\*?[\]!# ]/g, "\\$&")}/`);
    const saved = [...FILES.map((file) => `/${file}`), ...FOLDERS.map((folder) => `/${folder}/`)];
    write("exclude", ["/*", ...saved.map((path) => `!${path}`), ...stay, ...LITTER]);
    write("sparse-checkout", saved);
    await this.#git.run(["config", "core.sparseCheckout", "true"]);
  }

  /** The experts that are not saved, because the user said so or they are a repository themselves */
  #stayHere(): string[] {
    const { experts = {} } = this.#settings ?? {};
    const directory = join(this.#place.home, EXPERTS);
    const folders = existsSync(directory) ? readdirSync(directory) : [];
    const chosen = Object.keys(experts).filter((id) => experts[id]!.onlyHere);
    return [...new Set([...chosen, ...folders.filter((id) => existsSync(join(directory, id, ".git")))])];
  }

  /**
   * Uses what another computer has saved. Where this one has something else, it is put aside. If
   * that fails halfway, it begins again the next time, because the copy has no commit until the end.
   */
  async #adopt(news: string): Promise<void> {
    const { home } = this.#place;
    await this.#git.run(["read-tree", news]);
    const folders = FOLDERS.map((folder) => `${folder}/`);
    const saved = await this.#git.list(["ls-tree", "--name-only", news, ...FILES, ...folders]);
    const aside = join(home, "replaced", new Date().toISOString().replaceAll(":", "-"));
    for (const path of saved) {
      const here = join(home, path);
      const differing = ["ls-files", "--modified", "--others", "--exclude-standard", "--", path];
      const isSame = (await this.#git.list(differing)).length === 0;
      if (!existsSync(here) || isSame || (path === SETTINGS && this.#isNew())) continue;
      const target = join(aside, path);
      mkdirSync(dirname(target), { recursive: true });
      if (path === SETTINGS) copyFileSync(here, target);
      else renameSync(here, target);
      writeFileSync(this.#noteFile("replaced"), aside);
    }
    if (saved.length > 0) await this.#git.run(["checkout", "--quiet", "--", ...saved]);
    await this.#git.run(["update-ref", "HEAD", news]);
    // Marks the files that don't belong here, so that Git doesn't take them for deleted.
    await this.#git.run(["reset", "--quiet"]);
  }

  /** Whether the settings say nothing but which repository to use */
  #isNew(): boolean {
    const names = Object.keys(this.#settings ?? { mistake: true });
    return names.every((name) => name === "$schema" || name === "personalRepository");
  }

  async #save(): Promise<void> {
    const settings = this.#settings;
    if (!settings) return;
    await this.#leaveOutTheRest();
    for (const id of this.#stayHere()) {
      const path = `${EXPERTS}/${id}`;
      await this.#git.run(["rm", "-r", "--quiet", "--cached", "--ignore-unmatch", "--", path]);
    }
    for (const path of [...(findSecret(settings) ? [] : [SETTINGS]), GLOSSARY, ...FOLDERS]) {
      // Git complains about a path that it doesn't know and that isn't there either.
      const files = ["ls-files", "--cached", "--others", "--exclude-standard", "--", path];
      if ((await this.#git.list(files)).length > 0) await this.#git.run(["add", "--all", "--", path]);
    }
    const changed = await this.#git.list(["diff", "--cached", "--name-only", "--no-renames"]);
    if (changed.length === 0) return;
    const message = `Update ${namesOf(changed).join(", ")}`;
    await this.#git.runAsUser(["commit", "--quiet", "--no-verify", "-m", message]);
  }

  /** Adds what was changed elsewhere. Where the same was changed here, this computer counts. */
  async #merge(news: string): Promise<void> {
    const before = await this.#git.find("HEAD");
    this.#putAway();
    try {
      // Two computers may both have been the first to save something.
      const options = ["--strategy-option=ours", "--allow-unrelated-histories"];
      const files = await this.#git.merge(news, options);
      for (const file of files) {
        // One side has deleted it. What is still there on the other side stays.
        const side = (await this.#git.find(`:2:${file}`)) ? "--ours" : "--theirs";
        await this.#git.run(["checkout", "--quiet", side, "--", file]);
        await this.#git.run(["add", "--force", "--", file]);
      }
      if (files.length > 0) await this.#git.runAsUser(["commit", "--quiet", "--no-verify", "--no-edit"]);
    } finally {
      this.#bringBack();
    }
    await this.#mergeGlossary(before, news);
    // Lines that fit together for Git can still be wrong as settings.
    if (!this.#settings && (await this.#git.find(`${before}:${SETTINGS}`))) {
      await this.#git.run(["checkout", "--quiet", before!, "--", SETTINGS]);
    }
  }

  /** Both computers may have added terms at the same place, which Git takes for a conflict. */
  async #mergeGlossary(own: string | null, news: string): Promise<void> {
    const base = await this.#git.run(["merge-base", own!, news]).then((text) => text.trim(), () => null);
    const versions = await Promise.all([base, own, news].map((commit) => this.#glossaryOf(commit)));
    const [before = null, mine = null, theirs = null] = versions;
    const merged = mine === theirs ? null : mergeGlossaries(before, mine, theirs);
    if (merged !== null) writeText(join(this.#place.home, GLOSSARY), merged);
  }

  async #glossaryOf(commit: string | null): Promise<string | null> {
    const file = `${commit}:${GLOSSARY}`;
    return commit && (await this.#git.find(file)) ? this.#git.run(["show", file]) : null;
  }

  /** Git overwrites files that it was told to ignore, so the ones that stay here get out of its way. */
  #putAway(): void {
    mkdirSync(this.#away, { recursive: true });
    for (const id of this.#stayHere()) {
      const here = join(this.#place.home, EXPERTS, id);
      if (existsSync(here)) renameSync(here, join(this.#away, id));
    }
  }

  #bringBack(): void {
    if (!existsSync(this.#away)) return;
    for (const id of readdirSync(this.#away)) {
      const here = join(this.#place.home, EXPERTS, id);
      rmSync(here, { recursive: true, force: true });
      mkdirSync(dirname(here), { recursive: true });
      renameSync(join(this.#away, id), here);
    }
    rmdirSync(this.#away);
  }

  /** Settings from elsewhere may name another repository, or none. This computer stays with its own. */
  #keepRepository(): void {
    const { home, name } = this.#place;
    const settings = this.#settings;
    if (!settings || settings.personalRepository === name) return;
    writeText(configPath(home), changeSetting(readConfigText(home), ["personalRepository"], name));
  }

  async #isSame(commit: string, other: string | null): Promise<boolean> {
    if (!other) return false;
    const [one, two] = [commit, other].map((name) => this.#git.find(`${name}^{tree}`));
    return (await one) === (await two);
  }

  get #away(): string {
    return join(this.#git.gitDirectory, "tsukibito-away");
  }

  #note(name: string): string | null {
    return readIfExists(this.#noteFile(name)) || null;
  }

  #noteFile(name: string): string {
    return join(this.#git.gitDirectory, `tsukibito-${name}`);
  }
}
