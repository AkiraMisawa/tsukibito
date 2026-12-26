import { FACES } from "../shared/faces.ts";
import { readIfExists, writeJson } from "./files.ts";

/** The face of every expert that was ever seen, by its id. Once chosen it stays, because people know experts by it. */
export class Faces {
  readonly #path: string;
  readonly #chosen: Map<string, number>;

  constructor(path: string) {
    this.#path = path;
    this.#chosen = new Map(Object.entries(JSON.parse(readIfExists(path) ?? "{}")));
  }

  /** Expects all experts there are, so that new ones get a face that is still free. */
  of(ids: string[]): number[] {
    const added = ids.filter((id) => !this.#chosen.has(id));
    for (const id of added) this.#chosen.set(id, this.#choose(id, ids));
    if (added.length > 0) writeJson(this.#path, Object.fromEntries(this.#chosen));
    return ids.map((id) => this.#chosen.get(id)!);
  }

  #choose(id: string, ids: string[]): number {
    const uses = Array<number>(FACES).fill(0);
    for (const other of ids) {
      const face = this.#chosen.get(other);
      if (face !== undefined) uses[face]!++;
    }
    const least = Math.min(...uses);
    let face = hash(id) % FACES;
    while (uses[face]! > least) face = (face + 1) % FACES;
    return face;
  }
}

function hash(text: string): number {
  return [...text].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) >>> 0, 7);
}
