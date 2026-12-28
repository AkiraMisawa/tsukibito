import { useEffect, useRef, useState } from "react";
import type { ShownSecret } from "../shared/secrets.ts";
import { fetchSecrets, setHarmless } from "./api.ts";
import { formatMoment } from "./dates.ts";
import { useLanguage, useTexts } from "./language.ts";
import { chatLink, SECRETS } from "./place.ts";
import { withCode } from "./SettingItem.tsx";

/** How many entries show at first */
const FEW = 5;

type Props = {
  /** Whether the user has come for this part */
  isAim: boolean;
  onError: (error: unknown) => void;
};

/** How the app keeps secrets back, what it has kept back, and the way to say that something is none */
export function SecretSettings({ isAim, onError }: Props) {
  const texts = useTexts().secrets;
  const language = useLanguage();
  const [list, setList] = useState<ShownSecret[] | null>(null);
  const [showsAll, setShowsAll] = useState(false);
  const section = useRef<HTMLElement>(null);

  const load = () => fetchSecrets().then(setList);
  useEffect(() => void load().catch(onError), []);
  useEffect(() => {
    if (isAim && list) section.current?.scrollIntoView();
  }, [isAim, list !== null]);

  if (!list) return null;
  const shown = showsAll ? list : list.slice(0, FEW);
  return (
    <section ref={section} data-group={SECRETS} className="secrets" aria-label={texts.title}>
      <h2>{texts.title}</h2>
      <p>{texts.intro}</p>
      <dl>
        {texts.rules.map(([title, text]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>{withCode(text)}</dd>
          </div>
        ))}
      </dl>
      <h3>{texts.list}</h3>
      {list.length === 0 && <p className="dim">{texts.none}</p>}
      <ul>
        {shown.map(({ id, at, chatId, title, kind, how, place, harmless }) => (
          <li key={id}>
            <time dateTime={at}>{formatMoment(at, language)}</time>
            <div>
              <span className={harmless ? "dim" : undefined}>
                {harmless ? texts.harmless : texts.describe(texts.kinds[kind], texts.how[how])}
              </span>
              {place && <code>{place}</code>}
              {title && <a href={chatLink(chatId!)}>{title}</a>}
            </div>
            <button type="button" onClick={() => void setHarmless(id, !harmless).then(load).catch(onError)}>
              {harmless ? texts.undo : texts.mark}
            </button>
          </li>
        ))}
      </ul>
      {shown.length < list.length && (
        <button type="button" className="plain" onClick={() => setShowsAll(true)}>
          {texts.all(list.length)}
        </button>
      )}
      <p className="dim small">{texts.hint}</p>
    </section>
  );
}
