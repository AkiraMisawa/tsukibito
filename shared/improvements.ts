/** What a command wanted when the sandbox stopped it, as far as its output tells */
export type Wanted = "listen" | "connect" | "write" | "start";

/**
 * Something that the sandbox stops again and again, for the user to have the app improved. Everything
 * here comes from lists of the app, so that it names no code, file or repository of the user.
 */
export type Improvement = {
  /** What was wanted. For a program, null, if its output doesn't tell */
  id: string;
  wanted: Wanted | null;
  /** Usual programs that ran into it, such as npm */
  programs: string[];
  /** Such as "EPERM" */
  codes: string[];
  requests: number;
  repositories: number;
  /** When it was first seen among these, in ISO 8601 */
  since: string;
  /** Whether it went well outside of the sandbox */
  outside: boolean;
  system: "Linux" | "macOS" | "Windows";
  /** The id of the expert who works on the code of the app */
  expert: string;
};

/** What the user says to a proposal of the app. "later" until it has come back as often once more */
export const proposalAnswers = ["ask", "later", "never"] as const;
export type ProposalAnswer = (typeof proposalAnswers)[number];
