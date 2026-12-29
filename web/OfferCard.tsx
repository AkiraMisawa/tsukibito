import type { Offer } from "../shared/permissions.ts";
import { useTexts } from "./language.ts";
import { permissionsLink } from "./place.ts";

type Props = { offer: Offer; onAnswer: (answer: NonNullable<Offer["answer"]>) => void };

/** Suggests to allow several sites together. Then it says what came of it, until the user writes again. */
export function OfferCard({ offer: { target, sites, pages, answer }, onAnswer }: Props) {
  const texts = useTexts().offer;
  if (answer === "declined") return <p className="dim small">{texts.declined}</p>;
  if (answer === "allowed") {
    return (
      <p className="dim small">
        {texts.allowed(target)} <a href={permissionsLink}>{texts.settings}</a>
      </p>
    );
  }
  return (
    <section className="approval" aria-label={texts.label}>
      <h3>{texts.title(target.slice(2))}</h3>
      <p className="subject">{target}</p>
      <p>{texts.about(sites.length, pages)}</p>
      <details>
        <summary>{texts.sites(sites.length)}</summary>
        <ul>
          {sites.map((site) => (
            <li key={site}>
              <code>{site}</code>
            </li>
          ))}
        </ul>
      </details>
      <div className="choices">
        <button type="button" className="main" onClick={() => onAnswer("allowed")}>
          {texts.allow}
        </button>
        <button type="button" onClick={() => onAnswer("declined")}>
          {texts.decline}
        </button>
      </div>
      <p className="dim small">{texts.hint}</p>
    </section>
  );
}
