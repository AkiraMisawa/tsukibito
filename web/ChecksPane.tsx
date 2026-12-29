import { useEffect, useState } from "react";
import { describeStep, type Judged, type JudgedHere, type Step } from "../shared/permissions.ts";
import { fetchChecks } from "./api.ts";
import { Edge } from "./Edge.tsx";
import { useTexts } from "./language.ts";
import { Stopped } from "./NotDone.tsx";
import { permissionsLink } from "./place.ts";
import { useEscape } from "./useEscape.ts";

type Props = {
  chatId: string;
  /** What the conversation says about them. The list is loaded again when this changes */
  judged: JudgedHere;
  /** Whether a reply is in progress, which would do what the user allows and then hear of it again */
  running: boolean;
  onAllow: (ids: string[]) => void;
  onClose: () => void;
  onError: (error: unknown) => void;
};

/** What the automatic mode has checked in a conversation, beside it */
export function ChecksPane({ chatId, judged, running, onAllow, onClose, onError }: Props) {
  const texts = useTexts().checks;
  const [checks, setChecks] = useState<Judged[]>([]);
  useEscape(onClose);

  useEffect(() => {
    let current = true;
    fetchChecks(chatId).then((checks) => current && setChecks(checks), onError);
    return () => {
      current = false;
    };
  }, [chatId, judged]);

  const stops = checks.filter(({ stopped }) => stopped);
  const passed = checks.filter(({ stopped }) => !stopped);
  const groups = Map.groupBy(passed, ({ step }) => describeGroup(step, texts));
  return (
    <aside className="panel pane beside checks" aria-label={texts.title}>
      <Edge of="pane" />
      <header>
        <h2 title={texts.title}>{texts.title}</h2>
        <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      <div className="scroll">
        {stops.length > 0 && (
          <section>
            <h2>{texts.skipped(stops.length)}</h2>
            <ul>
              {stops.map(({ id, stopped, step, reason }) => (
                <li key={id}>
                  <Stopped
                    stopped={{ id, step, reason: stopped === "allowed" || stopped === "done" ? texts.allowedLater : reason }}
                    onAllow={!running && (stopped === "open" || stopped === "skipped") ? () => onAllow([id]) : undefined}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {passed.length > 0 && (
          <section>
            <h2>{texts.passed(passed.length)}</h2>
            <ul>
              {[...groups].map(([name, checks]) => (
                <li key={name}>
                  <details>
                    <summary>
                      {name} <span className="dim">{texts.count(checks.length)}</span>
                    </summary>
                    <ul>
                      {checks.map(({ id, step }) => (
                        <li key={id}>
                          <code>{describeDetail(step)}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                  <p className="dim small">{checks[0]!.reason}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="small">
          <a href={permissionsLink}>{texts.settings}</a>
        </p>
      </div>
    </aside>
  );
}

/** What stands together: pages of a site, uses of a tool, or commands */
function describeGroup(step: Step, texts: ReturnType<typeof useTexts>["checks"]): string {
  if (step.kind === "command") return texts.commands;
  if (step.kind === "network") return texts.connections(step.site);
  return step.kind === "page" || step.kind === "browser" ? step.site : describeStep(step).subject;
}

function describeDetail(step: Step): string {
  if (step.kind === "network") return step.commands.at(-1) ?? step.site;
  const { subject, content } = describeStep(step);
  return content ?? subject;
}
