import type { ModelOption } from "../shared/chat.ts";
import { efforts, type Effort } from "../shared/effort.ts";
import { useTexts } from "./language.ts";

type Props = {
  /** What the models offer */
  offered: Effort[];
  value: Effort | null;
  /** What it means to choose none */
  noneLabel?: string;
  /** Whose effort it is, if there are several */
  name?: string;
  onChange: (effort: Effort | null) => void;
};

/** The levels of one model, or of any of them if it isn't known which one it will be */
export function offeredEfforts(options: ModelOption[], model: string | null): Effort[] {
  const known = options.find(({ id }) => id === model);
  return known ? known.efforts : options.flatMap((option) => option.efforts);
}

/** Shows nothing if there is nothing to choose from. */
export function EffortPicker({ offered, value, noneLabel, name, onChange }: Props) {
  const texts = useTexts().effort;
  // A saved level stays visible, also when no model offers it now.
  const levels = efforts.filter((effort) => effort === value || offered.includes(effort));
  if (levels.length === 0) return null;
  return (
    <label>
      {texts.label}
      <select
        aria-label={name}
        value={value ?? ""}
        onChange={(event) => onChange((event.target.value || null) as Effort | null)}
      >
        <option value="">{noneLabel ?? texts.standard}</option>
        {levels.map((effort) => (
          <option key={effort} value={effort}>
            {texts.levels[effort]}
          </option>
        ))}
      </select>
    </label>
  );
}
