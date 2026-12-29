import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import type { Person } from "./people.ts";

type Props = {
  crew: Person[];
  /** Set where the user can put someone else in charge */
  change?: {
    others: Person[];
    /** Nobody can take over while someone is at work */
    disabled: boolean;
    onChange: (id: string | null) => void;
  };
};

/** Who works on a thread, in small: first whoever is in charge, then those who help */
export function Crew({ crew: [lead, ...helpers], change }: Props) {
  const texts = useTexts().project.crew;
  if (!lead) return null;
  return (
    <span className="crew">
      <span title={change?.disabled ? texts.later : texts.lead}>
        {change && texts.lead}
        <Face shape={lead.shape} />
        {change ? (
          <select
            aria-label={texts.lead}
            value={lead.id ?? ""}
            disabled={change.disabled}
            onChange={({ target }) => change.onChange(target.value || null)}
          >
            {[lead, ...change.others].map(({ id, name }) => (
              <option key={id} value={id ?? ""}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          lead.name
        )}
      </span>
      {helpers.map(({ id, name, shape }) => (
        <span key={id} className="helps" title={texts.helps}>
          <Face shape={shape} />
          {name}
        </span>
      ))}
    </span>
  );
}
