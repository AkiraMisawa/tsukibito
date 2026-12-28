import type { OnComments } from "../shared/pullRequests.ts";
import { useTexts } from "./language.ts";
import { Switch } from "./Switch.tsx";

type Props = {
  /** Not set if the user begins with comments */
  state?: OnComments;
  onChange: (on: boolean) => void;
};

/** Whether an expert begins by itself with comments on its pull requests, above the input of the request */
export function CommentsSwitch({ state, onChange }: Props) {
  const texts = useTexts().pullRequest.onComments;
  return (
    <div className="on-comments">
      <Switch label={texts.label} on={state !== undefined} onChange={onChange} />
      <p>
        {texts.label} <small className={state === "used-up" ? "alert" : "dim"}>{texts[state ?? "begins"]}</small>
      </p>
    </div>
  );
}
