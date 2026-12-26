import { en } from "../shared/locales/en.ts";
import { explain, type Problem } from "../shared/problems.ts";

/** An error the user can do something about. The message is in English for logs and models. */
export class UserError extends Error {
  readonly problem: Problem;
  readonly status: 400 | 403 | 404 | 409 | 413;

  constructor(code: Problem["code"], detail?: string, status: UserError["status"] = 400) {
    const problem = { code, detail };
    super(explain(en, problem));
    this.problem = problem;
    this.status = status;
  }
}

export function toProblem(error: unknown): Problem {
  if (error instanceof UserError) return error.problem;
  return { code: "unexpected", detail: (error as Error).message };
}

export function isMissingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}
