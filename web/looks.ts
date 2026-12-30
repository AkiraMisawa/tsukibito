import { createContext, useContext, useMemo } from "react";
import type { ConfigFile } from "../shared/config.ts";
import { diagramUses, usualLooks, type DiagramLook, type DiagramUse, type Looks, type LookWishes } from "../shared/diagram.ts";
import type { SettingsView } from "../shared/settings.ts";
import { changeSetting } from "./api.ts";

/** The part of the settings about each look */
export const LOOK_SETTINGS = { work: "diagramsForWork", show: "diagramsToShow" } as const satisfies Record<DiagramUse, keyof ConfigFile>;

/** How diagrams look for which the user has chosen nothing else */
type WantedLooks = {
  looks: Looks;
  /** Keeps in the settings what the user wants from now on. What it returns takes that back */
  remember: (wishes: LookWishes) => Promise<() => Promise<void>>;
};

export const LooksContext = createContext<WantedLooks>({ looks: usualLooks, remember: async () => async () => {} });

export const useLooks = () => useContext(LooksContext);

export function useWantedLooks(values: ConfigFile | undefined, onChange: (view: SettingsView) => void): WantedLooks {
  return useMemo(() => {
    const looks: Looks = {
      work: { ...usualLooks.work, ...values?.diagramsForWork },
      show: { ...usualLooks.show, ...values?.diagramsToShow },
    };
    async function save(use: DiagramUse, choices: Partial<DiagramLook>) {
      for (const [kind, value] of Object.entries(choices)) {
        const usual = usualLooks[use][kind as keyof DiagramLook];
        onChange(await changeSetting([LOOK_SETTINGS[use], kind], value === usual ? undefined : value));
      }
    }
    async function remember(wishes: LookWishes) {
      for (const use of diagramUses) await save(use, wishes[use] ?? {});
      return async () => {
        for (const use of diagramUses) {
          const kinds = Object.keys(wishes[use] ?? {}) as (keyof DiagramLook)[];
          await save(use, Object.fromEntries(kinds.map((kind) => [kind, looks[use][kind]])));
        }
      };
    }
    return { looks, remember };
  }, [JSON.stringify([values?.diagramsForWork, values?.diagramsToShow])]);
}
