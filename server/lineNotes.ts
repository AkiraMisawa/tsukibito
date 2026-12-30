import type { AddedPart, LinesPart } from "../shared/inquiries.ts";
import type { LineNote, NoteAnswer } from "../shared/lineNotes.ts";
import type { Requests } from "./requests.ts";

/** Notes of a request that the user hasn't put away */
export type KeptNotes = { notes: LineNote[]; /** The highest number so far. No other note gets it again */ last: number };

/** What the user has said about lines of a change, until they put it away. The requests themselves keep it. */
export class LineNotes {
  readonly #requests: Requests;
  readonly #onChange: (request: string) => void;
  /** Of which notes whoever works on a request was reminded last */
  readonly #reminded = new Map<string, string>();

  /** @param onChange Called with the id of the request whenever they have changed */
  constructor(requests: Requests, onChange: (request: string) => void) {
    this.#requests = requests;
    this.#onChange = onChange;
  }

  of(request: string): LineNote[] {
    return this.#requests.get(request)?.lineNotes?.notes ?? [];
  }

  /** Keeps those of a message. Returns its parts with their numbers */
  add(request: string, parts: AddedPart[]): AddedPart[] {
    if (!parts.some(hasNote) || !this.#requests.get(request)) return parts;
    let { last } = this.#requests.get(request)!.lineNotes ?? { last: 0 };
    const numbered = parts.map((part) => (hasNote(part) ? { ...part, id: ++last } : part));
    this.#set(request, { notes: [...this.of(request), ...numbered.filter(isNumbered)], last });
    return numbered;
  }

  /** The user has taken back the message with them, or it was never sent. */
  takeBack(request: string, parts: AddedPart[] = []): void {
    for (const part of parts) if (isNumbered(part)) this.putAway(request, part.id);
  }

  putAway(request: string, id: number): void {
    const { notes, last } = this.#requests.get(request)?.lineNotes ?? { notes: [], last: 0 };
    const others = notes.filter((note) => note.id !== id);
    if (others.length < notes.length) this.#set(request, { notes: others, last });
  }

  /** Whoever works on the request answers one. Returns what they hear */
  answer(request: string, id: number, answer: NoteAnswer): string {
    const notes = this.of(request);
    const index = notes.findIndex((note) => note.id === id);
    if (index === -1) return "The user has put it away meanwhile. Go on";
    const { last } = this.#requests.get(request)!.lineNotes!;
    this.#set(request, { notes: notes.with(index, { ...notes[index]!, answer }), last });
    return "The user sees it below the lines, so don't repeat it";
  }

  /**
   * What whoever works on the request hears when they are about to end their answer without one to
   * every note. Once for the same notes. `waiting` are parts of messages that they haven't got yet
   */
  remind(request: string, waiting: AddedPart[]): string | null {
    const unknown = waiting.filter(isNumbered).map(({ id }) => id);
    const open = this.of(request).filter(({ id, answer }) => !answer && !unknown.includes(id));
    const now = open.map(({ id }) => id).join(", ");
    if (now === "" || this.#reminded.get(request) === now) return null;
    this.#reminded.set(request, now);
    return `Notes of the user that have no answer yet: ${now}. Use answer_note`;
  }

  forget(request: string): void {
    this.#reminded.delete(request);
  }

  #set(request: string, lineNotes: KeptNotes): void {
    this.#requests.set(request, { ...this.#requests.get(request)!, lineNotes });
    this.#onChange(request);
  }
}

const hasNote = (part: AddedPart): part is LinesPart & { note: string } => "change" in part && part.note !== undefined;
const isNumbered = (part: AddedPart): part is LineNote => hasNote(part) && part.id !== undefined;

/** What the user says about lines, without the lines */
export const notesIn = (parts: AddedPart[] = []): string[] => parts.filter(hasNote).map(({ note }) => note);
