import type { Trial } from "../shared/chat.ts";
import { Edge } from "./Edge.tsx";
import { useTexts } from "./language.ts";
import { StateMark } from "./State.tsx";
import { useEscape } from "./useEscape.ts";

/** The page at a moment when an expert has tried something */
export type Seen = { picture: string; about: string };

type BoxProps = {
  trials: Trial[];
  /** What stands beside the conversation */
  shown?: Seen;
  onShow: (seen: Seen) => void;
};

/** What an expert has tried in its web app, in the conversation. A press shows the page at that moment. */
export function TrialBox({ trials, shown, onShow }: BoxProps) {
  const texts = useTexts().browser.trials;
  /** A text that opens a picture */
  const link = (text: string, seen: Seen) => (
    <button
      type="button"
      title={texts.show}
      aria-current={seen.picture === shown?.picture && seen.about === shown.about}
      onClick={() => onShow(seen)}
    >
      {text}
    </button>
  );
  return (
    <section className="trial-box" aria-label={texts.label}>
      <p className="dim small">{texts.label}</p>
      <ul>
        {trials.map(({ what, works, picture, problem }, index) => (
          <li key={index}>
            {works ? <StateMark state="done" label={texts.works} /> : <FailedMark label={texts.fails} />}
            {link(what, { picture, about: texts.seen(what) })}
            {problem && (
              <p className="small">
                {problem.picture
                  ? link(problem.text, { picture: problem.picture, about: texts.seenWrong(problem.text) })
                  : problem.text}
                {works && <span className="dim"> {texts.corrected}</span>}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FailedMark({ label }: { label: string }) {
  return (
    <svg className="mark failed" viewBox="0 0 12 12" role="img" aria-label={label}>
      <path d="M3 3l6 6M9 3L3 9" />
    </svg>
  );
}

type PaneProps = {
  seen: Seen;
  /** Goes back to the page as it is now. Missing if there is none */
  onBack?: () => void;
  onClose: () => void;
};

/** One of these moments, beside the conversation */
export function SeenPane({ seen, onBack, onClose }: PaneProps) {
  const texts = useTexts().browser.trials;
  useEscape(onClose);
  return (
    <aside className="panel pane beside seen" aria-label={texts.label}>
      <Edge of="file" />
      <header>
        <h2>{texts.label}</h2>
        <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>
      </header>
      <div className="scroll">
        <img src={`/api/pictures/${seen.picture}`} alt={seen.about} />
      </div>
      <div className="acting">
        <span title={seen.about}>{seen.about}</span>
        {onBack && (
          <button type="button" onClick={onBack}>
            {texts.back}
          </button>
        )}
      </div>
    </aside>
  );
}
