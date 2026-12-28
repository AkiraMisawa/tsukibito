import type { OpenedAccess } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

/** What was opened for commands, in one quiet line */
export function OpenedLine({ access: { kind, target } }: { access: OpenedAccess }) {
  const texts = useTexts().access;
  return (
    <p className="opened small dim">
      {texts[kind]}{" "}
      {target.split("\n").map((one) => (
        <code key={one}>{one}</code>
      ))}{" "}
      {kind !== "programs" && texts.byUser}
    </p>
  );
}
