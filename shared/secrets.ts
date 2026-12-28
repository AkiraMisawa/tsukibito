/** "variable" is the value of an environment variable that the app knows to be secret. */
export type SecretKind = "password" | "key" | "token" | "variable" | "file";

/** What the app has kept from the models, or from others. It never says the secret itself */
export type KeptSecret = {
  id: string;
  /** In ISO 8601 */
  at: string;
  /** Not set if it wasn't in a conversation, but in a file that the user wanted to share */
  chatId: string | null;
  kind: SecretKind;
  /** "hidden" from the model, "unread" for a whole file, or "stopped" before it went out */
  how: "hidden" | "unread" | "stopped";
  /**
   * What it is called where it was hidden, such as DB_PASSWORD, the path of the file, or where it
   * would have gone. null if that isn't known
   */
  place: string | null;
  /** Whether the user has said that it is no secret. Then it passes everywhere */
  harmless: boolean;
};

/** `title` is the one of the conversation. */
export type ShownSecret = KeptSecret & { title: string | null };
