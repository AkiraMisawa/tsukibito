type Props = { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void };

export function Switch({ label, on, disabled, onChange }: Props) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}
