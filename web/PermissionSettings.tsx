import { useEffect, useState, type ReactNode } from "react";
import type { AlwaysAsked, ShownAsked, ShownJudged } from "../shared/permissions.ts";
import type { KnownWay } from "../shared/knownWays.ts";
import type { Solution } from "../shared/solutions.ts";
import {
  alwaysAsk,
  askNoMore,
  fetchAsked,
  fetchJudged,
  fetchOffers,
  fetchPermissions,
  fetchKnownWays,
  fetchSolutions,
  fetchUnused,
  forgetKnownWay,
  forgetSolution,
} from "./api.ts";
import { AllowedList, type AllowedLists } from "./AllowedList.tsx";
import { AlwaysAsk } from "./AlwaysAsk.tsx";
import { JudgedList } from "./JudgedList.tsx";
import { useTexts } from "./language.ts";
import { KnownWayList, LearnedList } from "./LearnedList.tsx";
import { PERMISSIONS } from "./place.ts";
import { useAim } from "./useAim.ts";

type Props = {
  /** The settings about when they are asked */
  children: ReactNode;
  /** Those about what commands can read without a question */
  reading: ReactNode;
  /** The names of the MCP servers in the settings */
  servers: string[];
  /** Whether the user has come for this part */
  isAim: boolean;
  onError: (error: unknown) => void;
};

/**
 * When the user is asked: the mode, the one list of what they have allowed for good, what they are
 * always asked about, what commands can read, and at the end the record of the automatic mode and
 * what was learned about the sandbox.
 */
export function PermissionSettings({ children, reading, servers, isAim, onError }: Props) {
  const texts = useTexts().permissions;
  const [allowed, setAllowed] = useState<AllowedLists | null>(null);
  const [asked, setAsked] = useState<ShownAsked[]>([]);
  const [judged, setJudged] = useState<ShownJudged[]>([]);
  const [solutions, setSolutions] = useState<Solution[]>([]);
  const [ways, setWays] = useState<KnownWay[]>([]);
  const section = useAim(isAim, allowed !== null);

  const load = async () => {
    const [current, unused, offers] = await Promise.all([fetchPermissions(), fetchUnused(), fetchOffers()]);
    setAllowed({ current, unused, offers });
  };
  const loadAsked = () => fetchAsked().then(setAsked);
  useEffect(
    () => {
      const learned = [fetchJudged().then(setJudged), fetchSolutions().then(setSolutions), fetchKnownWays().then(setWays)];
      void Promise.all([load(), loadAsked(), ...learned]).catch(onError);
    },
    [],
  );

  const changeAsked = (change: (one: AlwaysAsked) => Promise<unknown>) => (one: AlwaysAsked) =>
    void change(one).then(loadAsked).catch(onError);

  if (!allowed) return null;
  return (
    <section ref={section} data-group={PERMISSIONS} className="record" aria-label={texts.title}>
      <h2>{texts.title}</h2>
      <p>{texts.intro}</p>
      {children}
      <AllowedList {...allowed} onAdd={load} onError={onError} />
      <AlwaysAsk
        asked={asked}
        servers={servers}
        judged={judged}
        onAsk={changeAsked(alwaysAsk)}
        onEnd={changeAsked(askNoMore)}
      />
      {reading}
      <h3>{texts.record}</h3>
      <p className="dim small">{texts.recordHint}</p>
      <JudgedList judged={judged} />
      <LearnedList all={solutions} onForget={(id) => void forgetSolution(id).catch(onError)} />
      <KnownWayList all={ways} onForget={(id) => void forgetKnownWay(id).catch(onError)} />
    </section>
  );
}
