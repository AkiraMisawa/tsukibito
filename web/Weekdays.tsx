import { useLanguage } from "./language.ts";
import { weekdayNames } from "./triggerTexts.ts";

type Props = {
  /** From 0 (Sunday) to 6 */
  chosen: number[];
  onChange: (days: number[]) => void;
};

/** A box for each day of the week */
export function Weekdays({ chosen, onChange }: Props) {
  return weekdayNames(useLanguage()).map((name, day) => (
    <label key={day}>
      <input
        type="checkbox"
        checked={chosen.includes(day)}
        onChange={({ target }) => {
          const others = chosen.filter((other) => other !== day);
          onChange(target.checked ? [...others, day] : others);
        }}
      />
      {name}
    </label>
  ));
}
