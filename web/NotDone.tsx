import { describeStep, type StoppedStep } from "../shared/permissions.ts";
import { useTexts } from "./language.ts";

type Props = {
  steps: StoppedStep[];
  onAllow: (ids: string[]) => void;
};

/**
 * What was stopped although the work can't do without it. The user can allow it, once and as it was.
 * Nothing waits for an answer, so it doesn't look like a question.
 */
export function NotDone({ steps, onAllow }: Props) {
  const texts = useTexts().checks;
  return (
    <section className="not-done" aria-label={texts.notDone}>
      <p className="dim small">{texts.notDone}</p>
      {steps.map((stopped) => (
        <Stopped key={stopped.id} stopped={stopped} onAllow={() => onAllow([stopped.id])} />
      ))}
      {steps.length > 1 && (
        <button type="button" className="plain go-on" onClick={() => onAllow(steps.map(({ id }) => id))}>
          {texts.allowAll(steps.length)}
        </button>
      )}
    </section>
  );
}

type StoppedProps = {
  stopped: StoppedStep;
  /** Not set if the user can't allow it any more, or not now */
  onAllow?: () => void;
};

/** One of them, with why it was stopped */
export function Stopped({ stopped: { step, reason }, onAllow }: StoppedProps) {
  const texts = useTexts().checks;
  const { subject, content } = describeStep(step);
  return (
    <div>
      {!(step.kind === "command" && content) && (
        <p>
          <code>{subject}</code>
        </p>
      )}
      {content && <pre className="content">{content}</pre>}
      <p className="dim small">{reason}</p>
      {onAllow && (
        <button type="button" className="plain go-on" onClick={onAllow}>
          {texts.allow}
        </button>
      )}
    </div>
  );
}
