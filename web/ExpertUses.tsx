import { useEffect, useState } from "react";
import { covers, type Allowed, type Target } from "../shared/permissions.ts";
import { allowForGood, fetchPermissions } from "./api.ts";
import { useTexts } from "./language.ts";
import { permissionsLink } from "./place.ts";

type Props = {
  /** What the file of the expert names */
  uses: Target[];
  /** Passes null when an attempt begins */
  onError: (error: unknown) => void;
};

/** What an expert uses, and the way to allow at once what the user hasn't allowed yet */
export function ExpertUses({ uses, onError }: Props) {
  const { expert: texts, permissions } = useTexts();
  const [allowed, setAllowed] = useState<Allowed[] | null>(null);
  /** What the user doesn't want to allow */
  const [left, setLeft] = useState<Target[]>([]);

  const load = () => fetchPermissions().then(setAllowed);
  useEffect(() => void load().catch(onError), []);

  if (!allowed) return null;
  const isOpen = (target: Target) => !allowed.some((one) => covers(one, target));
  const chosen = uses.filter((target) => isOpen(target) && !left.includes(target));

  async function allow() {
    onError(null);
    await allowForGood(chosen).then(load).catch(onError);
  }

  return (
    <section aria-label={texts.uses} className="uses">
      <h2>{texts.uses}</h2>
      <p>{texts.usesHint}</p>
      <ul>
        {uses.map((use) => {
          const { kind, target } = use;
          const name = kind === "site" ? target : permissions.tools(target);
          return (
            <li key={`${kind}:${target}`}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!left.includes(use)}
                  disabled={!isOpen(use)}
                  onChange={({ target: { checked } }) =>
                    setLeft(checked ? left.filter((one) => one !== use) : [...left, use])
                  }
                />
                {name}
              </label>
              {!isOpen(use) && <a href={permissionsLink}>{texts.useAllowed}</a>}
            </li>
          );
        })}
      </ul>
      {uses.some(isOpen) && (
        <p>
          <button type="button" disabled={chosen.length === 0} onClick={() => void allow()}>
            {texts.allowUses(chosen.length)}
          </button>
        </p>
      )}
    </section>
  );
}
