import type { KnownWay } from "../shared/knownWays.ts";
import type { Solution, Way } from "../shared/solutions.ts";
import { formatMoment } from "./dates.ts";
import { ForgettableList } from "./ForgettableList.tsx";
import { useLanguage, useTexts } from "./language.ts";

type Props<T> = { all: T[]; onForget: (id: string) => void };

/** What has got commands past the sandbox on this computer */
export function LearnedList({ all, onForget }: Props<Solution>) {
  const texts = useTexts().permissions.learned;
  const language = useLanguage();
  const entries = all.map((one) => {
    const way = "command" in one ? texts.ways[one.kind](one.command) : texts.ways.program;
    const helped = texts.helped(one.uses, formatMoment(one.last, language));
    const by = one.model ? [texts.foundBy(one.model)] : [];
    return { id: one.id, repository: one.repository, name: nameOf(one), isCode: true, about: [way, helped, ...by] };
  });
  return <ForgettableList title={texts.title} hint={texts.hint} {...{ entries, onForget }} />;
}

/** How conditions were verified before */
export function KnownWayList({ all, onForget }: Props<KnownWay>) {
  const { knownWays: texts, permissions } = useTexts();
  const language = useLanguage();
  const entries = all.map(({ id, repository, what, how, commands, isUsersWay, uses, last }) => {
    const used = permissions.learned.helped(uses, formatMoment(last, language));
    return { id, repository, name: how, about: [...(isUsersWay ? [texts.yours] : []), texts.shows(what), ...commands, used] };
  });
  return <ForgettableList title={texts.title} hint={texts.hint} {...{ entries, onForget }} />;
}

function nameOf(way: Way): string {
  switch (way.kind) {
    case "program":
      return way.program;
    case "instead":
      return way.instead;
    case "outside":
      return way.command;
    default:
      return way.target;
  }
}
