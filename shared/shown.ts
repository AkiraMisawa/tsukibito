// What tsukibito shows of the app beside the conversation, because the user wants to see it.

/** Something with an address in the app */
export type ShownThing = {
  /** Its address, such as "#usage" */
  link: string;
  /** "talk" is a conversation with tsukibito itself */
  kind: "page" | "file" | "request" | "task" | "note" | "talk";
  /** Empty for a page, which the screen names */
  title: string;
  /** The id of the expert that it comes from */
  by?: string;
  /** When it was changed last, in ISO 8601 */
  at?: string;
};

export type Shown = {
  thing: ShownThing;
  /** What the user can have meant as well */
  others: ShownThing[];
  /** Whether it opens by itself. Otherwise the user opens it */
  opens: boolean;
};
