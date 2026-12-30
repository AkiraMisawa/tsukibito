import { useState, type ReactNode } from "react";
import type { ConfigFile } from "../shared/config.ts";
import { diagramUses, type DiagramLook, type DiagramUse, type LookWishes } from "../shared/diagram.ts";
import type { SettingsView } from "../shared/settings.ts";
import { changeSetting } from "./api.ts";
import { useTexts } from "./language.ts";
import { LookChoices } from "./LookChoices.tsx";
import { LOOK_SETTINGS, useLooks } from "./looks.ts";
import { DIAGRAMS } from "./place.ts";
import { useAim } from "./useAim.ts";

type Props = {
  values: ConfigFile;
  /** The looks to show, which a search can narrow down */
  uses: DiagramUse[];
  /** Whether the user has come for this part */
  isAim: boolean;
  /** The other settings about diagrams */
  children: ReactNode;
  onChange: (view: SettingsView) => void;
  onError: (error: unknown) => void;
};

/** How diagrams look, with the same choices as above a diagram */
export function DiagramSettings({ values, uses, isAim, children, onChange, onError }: Props) {
  const texts = useTexts();
  const { looks, remember } = useLooks();
  const section = useAim(isAim, true);
  const [saved, setSaved] = useState<DiagramUse | null>(null);
  /** What the user has chosen here, until the settings have it */
  const [unsaved, setUnsaved] = useState<LookWishes>({});

  async function save(use: DiagramUse, change: () => Promise<unknown>) {
    setSaved(null);
    try {
      await change();
      setSaved(use);
    } catch (error) {
      onError(error);
    }
  }

  async function choose(use: DiagramUse, choice: Partial<DiagramLook>) {
    setUnsaved((now) => ({ ...now, [use]: { ...now[use], ...choice } }));
    await save(use, () => remember({ [use]: choice }));
    // They may have chosen something else meanwhile.
    const isNewer = ([kind, value]: [string, unknown]) => choice[kind as keyof DiagramLook] !== value;
    setUnsaved((now) => ({ ...now, [use]: Object.fromEntries(Object.entries(now[use] ?? {}).filter(isNewer)) }));
  }

  return (
    <section ref={section} data-group={DIAGRAMS}>
      <h2>{texts.settings.groups.diagrams}</h2>
      {diagramUses.filter((use) => uses.includes(use)).map((use) => {
        const place = LOOK_SETTINGS[use];
        const isChanged = Object.keys(values[place] ?? {}).length > 0;
        const name = texts.project.diagram.uses[use];
        return (
          <section key={use} className={isChanged ? "setting changed" : "setting"} aria-label={name}>
            <div className="title">
              <h3>{name}</h3>
              <code>{place}</code>
              {saved === use && <small role="status">{texts.settings.saved}</small>}
              {isChanged && (
                <button type="button" className="link" onClick={() => void save(use, async () => onChange(await changeSetting([place], undefined)))}>
                  {texts.settings.reset}
                </button>
              )}
            </div>
            <p className="dim">{texts.settings.items[`${place}.notes`].help}</p>
            <div className="diagram-choices">
              <LookChoices look={{ ...looks[use], ...unsaved[use] }} onChange={(choice) => void choose(use, choice)} />
            </div>
          </section>
        );
      })}
      {children}
    </section>
  );
}
