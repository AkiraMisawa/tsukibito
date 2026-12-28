/** What a page tells the app that shows it. The scripts of the page can make it up. */
export type PageNews = {
  /** A mistake in a script, an address that the page can't load, or the words that the user has marked */
  kind: "error" | "blocked" | "marked";
  text: string;
};
