import type { ModelOption } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

const GROUPS = [
  { provider: "azure", label: "Azure OpenAI" },
  { provider: "copilot", label: "GitHub Copilot" },
  { provider: "claude", label: "Claude" },
] as const;

type Props = {
  options: ModelOption[];
  value: string | undefined;
  /** If given, there is also a choice with this label and an empty value */
  noneLabel?: string;
  label?: string;
  onChange: (id: string) => void;
};

export function ModelPicker({ options, value, noneLabel, label: name, onChange }: Props) {
  const texts = useTexts().composer;
  return (
    <select aria-label={name ?? texts.model} value={value} onChange={(event) => onChange(event.target.value)}>
      {noneLabel && <option value="">{noneLabel}</option>}
      {value && !options.some(({ id }) => id === value) && <option value={value}>{value}</option>}
      {GROUPS.map(({ provider, label }) => {
        const models = options.filter((option) => option.provider === provider);
        if (models.length === 0) return null;
        return (
          <optgroup key={provider} label={label}>
            {models.map(({ id, name }) => (
              <option key={id} value={id}>
                {label} / {id === "auto" ? texts.autoModel : name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}
