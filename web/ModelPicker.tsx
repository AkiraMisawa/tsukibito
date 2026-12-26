import type { ModelOption } from "../shared/chat.ts";

const GROUPS = [
  { provider: "azure", label: "Azure OpenAI" },
  { provider: "copilot", label: "GitHub Copilot" },
] as const;

type Props = { options: ModelOption[]; value: string | undefined; onChange: (id: string) => void };

export function ModelPicker({ options, value, onChange }: Props) {
  return (
    <select aria-label="モデル" value={value} onChange={(event) => onChange(event.target.value)}>
      {GROUPS.map(({ provider, label }) => {
        const models = options.filter((option) => option.provider === provider);
        if (models.length === 0) return null;
        return (
          <optgroup key={provider} label={label}>
            {models.map(({ id, name }) => (
              <option key={id} value={id}>
                {label} / {name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}
