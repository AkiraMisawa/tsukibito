import { isUnverified, standingOf, type Condition, type Verification } from "../shared/conditions.ts";
import { ConditionLines } from "./ConditionLines.tsx";
import { useTexts } from "./language.ts";
import { Said } from "./Said.tsx";

type Props = {
  verification: Verification;
  /** The id of the condition whose evidence is beside the conversation */
  shown?: string;
  /** Missing where nothing can stand beside it */
  onShow?: (condition: string) => void;
};

/** What the app knows about whether a change does what it should. What isn't verified comes first. */
export function VerificationResults({ verification, shown, onShow }: Props) {
  const { conditions: all, verification: texts } = useTexts();
  const { needed, conditions, dropped, seconds, left } = verification;
  if (!needed) return <p className="small dim">{texts.unneeded}</p>;
  const isVerified = (condition: Condition) => standingOf(condition) === "verified";
  const verified = conditions.filter(isVerified);
  return (
    <section className="verification" aria-label={texts.label}>
      {isUnverified(verification) && (
        <div className="notice">
          <strong>{verified.length > 0 ? texts.partly : texts.unverified}</strong>
          {conditions.length === 0 && dropped.length === 0 && <p>{texts.none}</p>}
        </div>
      )}
      {conditions.length > 0 && (
        <p className="small">
          <b>{all.verified(verified.length, conditions.length)}</b>
          {seconds !== undefined && <span className="dim">{texts.took(seconds)}</span>}
        </p>
      )}
      <ConditionLines
        conditions={[...conditions.filter((condition) => !isVerified(condition)), ...verified]}
        explain={(_, standing) => (standing === "open" ? texts.open : texts.changedSince)}
        {...{ shown, onShow }}
      />
      {dropped.length > 0 && <p className="small dim">{texts.dropped(dropped)}</p>}
      <Said text={left} label={texts.left} />
    </section>
  );
}
