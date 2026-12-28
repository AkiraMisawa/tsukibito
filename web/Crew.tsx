import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import type { Person } from "./people.ts";

/** Who works on a thread, in small: first whoever is in charge, then those who help */
export function Crew({ crew: [lead, ...helpers] }: { crew: Person[] }) {
  const texts = useTexts().project.crew;
  if (!lead) return null;
  return (
    <span className="crew">
      <span title={texts.lead}>
        <Face shape={lead.shape} />
        {lead.name}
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
