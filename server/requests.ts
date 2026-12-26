import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { RequestOrigin } from "../shared/chat.ts";

export type RequestRecord = {
  /** 専門家のid */
  expert: string;
  /** tsukibitoが付けた題名。直接話し始めた依頼にはない */
  title?: string;
  /** tsukibitoが頼んだときの、頼んだ会話 */
  askedBy?: RequestOrigin;
  done: boolean;
  /** 一行の結論 */
  conclusion?: string;
};

/** 専門家への依頼の記録。会話のidごとに1件で、会話の中身はSDKが保存する。 */
export class Requests {
  readonly #path: string;
  readonly #records: Map<string, RequestRecord>;

  constructor(path: string) {
    this.#path = path;
    this.#records = new Map(Object.entries(load(path)));
  }

  get(id: string): RequestRecord | undefined {
    return this.#records.get(id);
  }

  set(id: string, record: RequestRecord): void {
    this.#records.set(id, record);
    this.#save();
  }

  delete(id: string): void {
    if (this.#records.delete(id)) this.#save();
  }

  #save(): void {
    // 書いている途中で止まっても壊れないよう、別名で書いてから置き換える。
    const temporary = `${this.#path}.tmp`;
    writeFileSync(temporary, JSON.stringify(Object.fromEntries(this.#records), null, 2));
    renameSync(temporary, this.#path);
  }
}

function load(path: string): Record<string, RequestRecord> {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`${path} を読めません: ${(error as Error).message}`);
  }
}
