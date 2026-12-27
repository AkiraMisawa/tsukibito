import { UserError } from "./errors.ts";
import { type Asking, GitCopy, type News } from "./gitCopy.ts";
import type { Copy } from "./sync.ts";

/**
 * This computer's copy of the repository with the shared experts. What the experts noted here and
 * hasn't reached the repository yet stays in the copy.
 */
export class SharedCopy implements Copy {
  readonly directory: string;
  readonly #git: GitCopy;

  constructor(place: { address: string; directory: string; program?: string }) {
    this.directory = place.directory;
    this.#git = new GitCopy(place);
  }

  get updatedAt(): string | null {
    return this.#git.updatedAt;
  }

  fetch(asking?: Asking): Promise<News> {
    return this.#git.fetch(asking);
  }

  async changesFiles({ commit: news }: News): Promise<boolean> {
    return this.#git.isMerging || (news !== null && !(await this.#git.includes(news)));
  }

  async takeIn({ commit: news }: News): Promise<void> {
    if (news) await this.#merge(news);
    this.#git.markUpdated();
  }

  /** Not possible yet. The user sends it by hand. */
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
    const files = await this.#git.merge(news);
    if (files.length === 0) return;
    await this.#git.giveUpMerge();
    throw new UserError("sharing-conflict", files.join(", "));
  }
}
