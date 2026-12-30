import { standingOf, type Condition, type Standing } from "../shared/conditions.ts";
import { useTexts } from "./language.ts";
import { FailedMark, StateMark } from "./State.tsx";

type Props = {
  conditions: Condition[];
  /** What stands below one as long as nobody knows whether it holds for the files as they are */
  explain: (condition: Condition, standing: "open" | "outdated") => string;
  /** The id of the one beside the conversation */
  shown?: string;
  /** Missing where nothing can stand beside it */
  onShow?: (id: string) => void;
};

/** How each of them stands, with what came out */
export function ConditionLines({ conditions, explain, shown, onShow }: Props) {
  const { looked } = useTexts().conditions.evidence;
  return (
    <ul>
      {conditions.map((condition) => {
        const { id, what, evidence } = condition;
        const standing = standingOf(condition);
        const isKnown = standing === "verified" || standing === "failed";
        return (
          <li key={id} className={standing}>
            <StandingMark standing={standing} />
            {onShow ? (
              <button type="button" aria-current={id === shown} onClick={() => onShow(id)}>
                {what}
              </button>
            ) : (
              <span>{what}</span>
            )}
            <small>{isKnown ? evidence!.at(-1)!.said || looked : explain(condition, standing)}</small>
          </li>
        );
      })}
    </ul>
  );
}

function StandingMark({ standing }: { standing: Standing }) {
  const label = useTexts().conditions.standings[standing];
  if (standing === "failed") return <FailedMark label={label} />;
  return <StateMark state={standing === "verified" ? "done" : "queued"} label={label} />;
}
