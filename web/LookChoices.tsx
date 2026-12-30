import { colourings, directions, textSizes, type DiagramLook } from "../shared/diagram.ts";
import { useTexts } from "./language.ts";

const KINDS = ["notes", "tech", "charts"] as const;
export type Kind = (typeof KINDS)[number];

type Props = {
  look: DiagramLook;
  /** What of it can be shown. All of it if not set */
  kinds?: readonly Kind[];
  onChange: (change: Partial<DiagramLook>) => void;
};

/** What the user can choose about how a diagram looks */
export function LookChoices({ look, kinds = KINDS, onChange }: Props) {
  const texts = useTexts().project.diagram;
  return (
    <>
      {KINDS.filter((kind) => kinds.includes(kind)).map((kind) => (
        <label key={kind} className="check">
          <input type="checkbox" checked={look[kind]} onChange={({ target }) => onChange({ [kind]: target.checked })} />
          {texts.kinds[kind]}
        </label>
      ))}
      <Choice label={texts.colours} names={texts.colourings} all={colourings} value={look.colours} onChange={(colours) => onChange({ colours })} />
      <Choice label={texts.direction} names={texts.directions} all={directions} value={look.direction} onChange={(direction) => onChange({ direction })} />
      <Choice label={texts.size} names={texts.sizes} all={textSizes} value={look.size} onChange={(size) => onChange({ size })} />
    </>
  );
}

type ChoiceProps<T extends string> = {
  label: string;
  names: Record<T, string>;
  all: readonly T[];
  value: T;
  onChange: (value: T) => void;
};

function Choice<T extends string>({ label, names, all, value, onChange }: ChoiceProps<T>) {
  return (
    <select aria-label={label} value={value} onChange={({ target }) => onChange(target.value as T)}>
      {all.map((each) => (
        <option key={each} value={each}>
          {names[each]}
        </option>
      ))}
    </select>
  );
}
