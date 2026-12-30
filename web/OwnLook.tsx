import { useState } from "react";
import { ownChoices, type ChosenLook, type DiagramLook, type DiagramUse } from "../shared/diagram.ts";
import { useTexts } from "./language.ts";
import { useLooks } from "./looks.ts";
import { diagramSettingsLink } from "./place.ts";

/** Another diagram of the project, with what the user has chosen for it */
export type OtherLook = { title: string; look?: ChosenLook };

type Props = {
  chosen: ChosenLook | undefined;
  others: OtherLook[];
  onError: (error: unknown) => void;
};

type Remembered = { use: DiagramUse; what: string; undo: () => Promise<void> };

/** Offers to draw all diagrams from now on as the user has chosen it for this one. Nothing is remembered without that. */
export function OwnLook({ chosen, others, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.project.diagram;
  const { looks, remember } = useLooks();
  const [remembered, setRemembered] = useState<Remembered | null>(null);
  const use = chosen?.use ?? "work";
  const own = ownChoices(chosen, looks);

  /** Takes the wish back, or has one. Both end when the settings have it. */
  async function change(next: () => Promise<Remembered | null>) {
    try {
      setRemembered(await next());
    } catch (error) {
      onError(error);
    }
  }

  if (Object.keys(own).length > 0) {
    const same = others.find(({ look }) => look?.[use] && Object.entries(own).every(([kind, value]) => look[use]![kind as keyof DiagramLook] === value));
    const what = nameChoices(own, texts);
    return (
      <p className="own-look small">
        <span>{same ? texts.same(same.title) : texts.onlyHere}</span>
        <button
          type="button"
          className="plain"
          title={what}
          onClick={() => void change(async () => ({ use, what, undo: await remember({ [use]: own }) }))}
        >
          {texts.always}
        </button>
      </p>
    );
  }
  if (remembered?.use !== use) return null;
  return (
    <p className="own-look small" role="status">
      <span>{texts.remembered(texts.uses[use], remembered.what)}</span>
      <button type="button" className="plain" onClick={() => void change(() => remembered.undo().then(() => null))}>
        {allTexts.corrected.undo}
      </button>
      <a href={diagramSettingsLink}>{allTexts.sidebar.settings}</a>
    </p>
  );
}

type DiagramTexts = ReturnType<typeof useTexts>["project"]["diagram"];

/** Such as "without explanations, large text" */
export function nameChoices(choices: Partial<DiagramLook>, texts: DiagramTexts): string {
  const { notes, tech, charts, colours, direction, size } = choices;
  const kinds = Object.entries({ notes, tech, charts }).flatMap(([kind, isShown]) =>
    isShown === undefined ? [] : [texts.shown(texts.kinds[kind as "notes"], isShown)],
  );
  const others = [colours && texts.colourings[colours], direction && texts.directions[direction], size && texts.sizes[size]];
  return [...kinds, ...others.filter((name) => name !== undefined)].join(texts.and);
}
