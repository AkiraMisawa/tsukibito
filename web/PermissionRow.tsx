import type { ReactNode } from "react";

type Props = {
  name: ReactNode;
  /** Since when it is there and how it was used, or that it was taken back */
  about: string;
  /** What is wrong with it */
  warning?: string | false;
  isRemoved?: boolean;
  /** The button and its name for screen readers, which says what it is about */
  action: string;
  label: string;
  onAct: () => void;
};

/** One line of the permissions in the settings */
export function PermissionRow({ name, about, warning, isRemoved, action, label, onAct }: Props) {
  return (
    <li className="permission">
      <div>
        <span className={isRemoved ? "dim" : undefined}>{name}</span>
        <span className="dim small">{about}</span>
        {warning && <span className="alert small">{warning}</span>}
      </div>
      <button type="button" aria-label={label} onClick={onAct}>
        {action}
      </button>
    </li>
  );
}
