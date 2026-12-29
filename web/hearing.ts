/** What listens to a microphone. It hands on files that the browser can read. */
export type Hearing = {
  level: Level;
  /** Ends it, and returns what was said since the last piece. Another piece may come before that. */
  rest: () => Promise<ArrayBuffer>;
  stop: () => void;
};

/** Gets what was said before a pause. */
export type OnPiece = (file: ArrayBuffer | Promise<ArrayBuffer>) => void;

/** How loud it is */
export class Level {
  readonly #first = Promise.withResolvers<void>();
  #loudest = 0;
  readonly hasSound = this.#first.promise;

  hear(samples: Float32Array): void {
    this.#loudest = Math.max(this.#loudest, ...samples.map(Math.abs));
    if (this.#loudest > 0) this.#first.resolve();
  }

  /** How loud it was since the last call, from 0 to 1 */
  take = (): number => {
    const level = this.#loudest;
    this.#loudest = 0;
    return level;
  };
}

export const atMost = (longest: number, promise: Promise<void>) =>
  Promise.race([promise, new Promise((resolve) => setTimeout(resolve, longest))]);
