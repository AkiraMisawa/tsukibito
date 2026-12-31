import { useTexts } from "./language.ts";

type Props = { path: string; isSeen: boolean; onToggle: () => void };

/** In the line with the name of a file: whether the user has seen it as it is now */
export function SeenBox({ path, isSeen, onToggle }: Props) {
  const texts = useTexts().changes;
  return (
    <label className="seen-box">
      <input type="checkbox" aria-label={texts.seenOf(path)} checked={isSeen} onChange={onToggle} />
      {texts.seen}
    </label>
  );
}
