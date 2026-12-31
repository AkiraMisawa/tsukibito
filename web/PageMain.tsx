import { useContext, type ReactNode } from "react";
import { GoContext } from "./beside.ts";

/** What a page is about. Beside a conversation, that is the main content of the window instead */
export function PageMain({ className, children }: { className?: string; children?: ReactNode }) {
  const isBeside = useContext(GoContext) !== null;
  if (!isBeside) return <main className={className}>{children}</main>;
  return <div className={["page", className].filter(Boolean).join(" ")}>{children}</div>;
}
