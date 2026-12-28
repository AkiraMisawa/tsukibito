import { useState } from "react";
import type { StoppedStep } from "../shared/permissions.ts";
import { useTexts } from "./language.ts";

type Props = {
  steps: StoppedStep[];
  onAllow: (ids: string[]) => void;
  onClose: () => void;
};

/** What the judge has stopped in the last reply. The user can still allow it, once and as it was. */
export function StoppedCard({ steps, onAllow, onClose }: Props) {
  const texts = useTexts().stopped;
  const [chosen, setChosen] = useState<string[]>([]);
  const only = steps.length === 1;
  const ids = steps.map(({ id }) => id).filter((id) => only || chosen.includes(id));
  return (
    <section className="approval stopped" aria-label={texts.label}>
      <h3>{texts.title}</h3>
      {steps.map(({ id, step, reason }) => {
        const name = step.kind === "page" ? step.url : `${step.server} / ${step.tool}`;
        return (
          <div key={id}>
            {only ? (
              <p className="subject">{name}</p>
            ) : (
              <label className="check subject">
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  onChange={({ target }) =>
                    setChosen(target.checked ? [...chosen, id] : chosen.filter((one) => one !== id))
                  }
                />
                {name}
              </label>
            )}
            {step.kind === "tool" && <pre className="content">{step.input}</pre>}
            <p>{reason}</p>
          </div>
        );
      })}
      <div className="choices">
        <button type="button" className="main" disabled={ids.length === 0} onClick={() => onAllow(ids)}>
          {only ? texts.allow : texts.allowChosen(ids.length)}
        </button>
        <button type="button" onClick={onClose}>
          {texts.close}
        </button>
      </div>
    </section>
  );
}
