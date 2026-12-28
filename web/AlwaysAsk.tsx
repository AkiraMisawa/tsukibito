import { useState, type FormEvent } from "react";
import { toolTarget, type AlwaysAsked, type ShownAsked, type ShownJudged } from "../shared/permissions.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";

type Props = {
  asked: ShownAsked[];
  /** The names of the MCP servers in the settings */
  servers: string[];
  /** Shows which tools there are. The app hears of one only when it is used */
  judged: ShownJudged[];
  onAsk: (asked: AlwaysAsked) => void;
  onEnd: (asked: AlwaysAsked) => void;
};

/** What the user wants to be asked about each time, whatever else is allowed */
export function AlwaysAsk({ asked, servers, judged, onAsk, onEnd }: Props) {
  const texts = useTexts().permissions;
  const language = useLanguage();
  const [chosen, setChosen] = useState("");

  const nameOf = ({ kind, target }: AlwaysAsked) =>
    kind === "tool" ? target.replace("/", " / ") : texts.changes(target);
  const hasServer = ({ kind, target }: AlwaysAsked) =>
    servers.some((server) => (kind === "tool" ? target.startsWith(`${server}/`) : target === server));
  const used = judged.flatMap(({ step }) => (step.kind === "tool" ? step : []));
  const choices = servers
    .flatMap((server): AlwaysAsked[] => {
      const tools = new Set(used.filter((step) => step.server === server).map(toolTarget));
      return [
        { kind: "changes", target: server },
        ...[...tools].sort().map((target) => ({ kind: "tool" as const, target })),
      ];
    })
    .filter(({ kind, target }) => !asked.some((one) => one.kind === kind && one.target === target));
  const choice = choices.find((one) => nameOf(one) === chosen);

  function add(event: FormEvent) {
    event.preventDefault();
    onAsk(choice!);
    setChosen("");
  }

  return (
    <>
      <h3>{texts.ask}</h3>
      <p className="dim small">{texts.askHint}</p>
      <ul>
        {asked.map((entry) => (
          <li key={nameOf(entry)}>
            <time dateTime={entry.since}>{formatMoment(entry.since, language)}</time>
            <div>
              <span>{nameOf(entry)}</span>
              {!hasServer(entry) && <span className="alert small">{texts.noServer}</span>}
            </div>
            <button type="button" aria-label={texts.removeAskOf(nameOf(entry))} onClick={() => onEnd(entry)}>
              {texts.remove}
            </button>
          </li>
        ))}
      </ul>
      {servers.length > 0 && (
        <form onSubmit={add}>
          <label>
            {texts.askAbout}
            <select value={choice ? chosen : ""} onChange={({ target }) => setChosen(target.value)}>
              <option value="">{texts.choose}</option>
              {choices.map((one) => (
                <option key={nameOf(one)}>{nameOf(one)}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={!choice}>
            {texts.addAsk}
          </button>
        </form>
      )}
    </>
  );
}
