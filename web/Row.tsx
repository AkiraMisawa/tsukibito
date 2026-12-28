import type { ReactNode } from "react";

export type RowProps = { name: string; hint?: string; children: ReactNode };

/** What it is, and beside it what the user can do about it */
export function Row({ name, hint, children }: RowProps) {
  return (
    <div className="row">
      <div>
        <b>{name}</b>
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}
