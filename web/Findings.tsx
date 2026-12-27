import type { Check, Verdict } from "../shared/reviews.ts";
import { locales } from "../shared/locales/index.ts";
import { translate } from "../shared/standards.ts";
import { useTexts } from "./language.ts";
import { pageLink } from "./place.ts";
import { ReplyText } from "./ReplyText.tsx";

/** What matters most comes first. "open" is what the agent hasn't answered. */
const ORDER: (Verdict | "open")[] = ["broken", "open", "kept", "unrelated"];

type Props = {
  /** Markdown */
  structure: string;
  checks: Check[];
  /** The files with rules that the agent got */
  rules?: string[];
};

/** What an agent says about the architecture and the standards. It is for the user only */
export function Findings({ structure, checks, rules = [] }: Props) {
  const texts = useTexts().review;
  return (
    <section className="findings">
      {structure && (
        <>
          <h3>{texts.structure}</h3>
          <ReplyText text={structure} writing={false} />
        </>
      )}
      <h3>
        {texts.standards} <a href={pageLink("standards")}>{texts.changeStandards}</a>
      </h3>
      {ORDER.map((verdict) => {
        const found = checks.filter((check) => (check.verdict ?? "open") === verdict);
        return found.length > 0 && <Group key={verdict} verdict={verdict} checks={found} />;
      })}
      {rules.length > 0 && (
        <p className="small dim">
          {texts.rules} {rules.join(", ")}
        </p>
      )}
    </section>
  );
}

function Group({ verdict, checks }: { verdict: Verdict | "open"; checks: Check[] }) {
  const all = useTexts();
  const say = (text: string) => translate(text, locales.en, all);
  return (
    <details open={verdict === "broken"}>
      <summary className={verdict}>{all.review.verdicts[verdict](checks.length)}</summary>
      <ul role="list">
        {checks.map(({ id, standard, item, reason }) => (
          <li key={`${id} ${item}`}>
            {say(item)} <small>{say(standard)}</small>
            {reason && <p>{reason}</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}
