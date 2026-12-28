import type { FileVersion } from "../shared/projects.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";

/** Says who wrote a file, and when. */
export function useOrigin(): (version: FileVersion) => string {
  const texts = useTexts().project;
  const people = usePeople();
  const language = useLanguage();
  return ({ expert, restored, updatedAt }) => {
    const time = formatMoment(updatedAt, language);
    if (restored !== undefined) return texts.writtenBy(texts.broughtBack(restored), time);
    return expert === undefined ? time : texts.writtenBy(people(expert).name, time);
  };
}
