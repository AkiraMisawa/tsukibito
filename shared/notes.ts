/** A Markdown file in which an expert keeps what it knows */
export type Note = {
  /** Relative to the folder of the expert, with / on every system */
  file: string;
  kind: "knowledge" | "skills";
  /** The first heading, or the name of the file */
  title: string;
  /** ISO 8601 */
  updatedAt: string;
};
