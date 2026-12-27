import { mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { UserError } from "./errors.ts";
import { type Asking, GitCopy, type News } from "./gitCopy.ts";
import { Proposals } from "./proposals.ts";
import type { Copy } from "./sync.ts";

type Options = {
  address: string;
  directory: string;
  /** The folder with the user's own experts */
  ownExperts: string;
  /** Where files go that something else has replaced */
  replaced: string;
  program?: string;
};

/**
 * This computer's copy of the repository with the shared experts. What the experts noted here and
 * hasn't reached the repository yet stays in the copy.
 */
export class SharedCopy implements Copy {
  readonly directory: string;
  readonly proposals: Proposals;
  readonly #git: GitCopy;
  readonly #options: Options;

  constructor(options: Options) {
    this.directory = options.directory;
    this.#options = options;
    this.#git = new GitCopy(options);
    this.proposals = new Proposals(this.#git);
  }

  get updatedAt(): string | null {
    return this.#git.updatedAt;
  }

  async fetch(asking?: Asking): Promise<News> {
    // First, so that what was merged in between is only noticed together with its files.
    await this.proposals.refresh(asking);
    return this.#git.fetch(asking);
  }

  async changesFiles({ commit: news }: News): Promise<boolean> {
    return this.#git.isMerging || (news !== null && !(await this.#git.includes(news)));
  }

  async takeIn(latest: News): Promise<void> {
    const news = latest.commit;
    if (news) {
      await this.#merge(news);
      const shared = await this.proposals.finish(news, this.#options.ownExperts);
      for (const id of shared) this.#putAside(id);
    }
    this.#git.markUpdated(latest);
  }

  /** Nothing gets to the others by itself. The user proposes it. */
  async send(): Promise<boolean> {
    return true;
  }

  async #merge(news: string): Promise<void> {
    await this.#git.giveUpMerge();
    if (await this.#git.includes(news)) return;
    if (await this.#git.run(["status", "--porcelain"])) {
      await this.#git.run(["add", "--all"]);
      const message = "Keep what was noted here";
      await this.#git.runAsUser(["commit", "--quiet", "--no-verify", "-m", message]);
    }
    const before = await this.#git.find("HEAD");
    const theirs = await this.proposals.settle(news, this.#options.ownExperts);
    const files = await this.#git.merge(theirs);
    if (files.length === 0) return;
    await this.#git.giveUpMerge();
    await this.#git.run(["reset", "--quiet", "--hard", before!]);
    throw new UserError("sharing-conflict", files.join(", "));
  }

  /** The user can still get the files of an own expert back. */
  #putAside(id: string): void {
    const { ownExperts, replaced } = this.#options;
    const target = join(replaced, new Date().toISOString().replaceAll(":", "-"), "experts", id);
    mkdirSync(dirname(target), { recursive: true });
    renameSync(join(ownExperts, id), target);
  }
}
