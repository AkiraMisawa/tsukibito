import { useContext, useRef, type MouseEvent, type ReactNode } from "react";
import type { ShownThing } from "../shared/shown.ts";
import { GoContext, PageContext } from "./beside.ts";
import { Edge } from "./Edge.tsx";
import { useTexts } from "./language.ts";
import type { Offer } from "./parts.ts";
import { isShowable, readPlace, type Place } from "./place.ts";
import { PointContext } from "./pointing.ts";
import { useEscapeFrom } from "./useEscape.ts";
import { isCovering, usePointer } from "./usePointed.ts";

/** What of the app is open beside a conversation */
export type OpenPage = {
  link: string;
  /** What tsukibito has found, the best first */
  found: ShownThing[];
  /** What was open there before, the last one last */
  before: string[];
};

type Props = {
  page: OpenPage;
  nameOf: (place: Place) => string;
  /** Gets what the user can call "this" */
  offer: Offer;
  onChange: (page: OpenPage) => void;
  /** `hasCovered` is whether it stood over the conversation. */
  onClose: (hasCovered: boolean) => void;
};

/** Any page of the app beside a conversation. What it links opens there as well. */
export function ShownPane({ page, nameOf, offer, onChange, onClose }: Props) {
  const { link, found, before } = page;
  const { shown: texts, project } = useTexts();
  const renderPage = useContext(PageContext);
  const pane = useRef<HTMLElement>(null);
  const place = readPlace(link);
  const last = before.at(-1);
  const goBack = last === undefined ? null : () => onChange({ ...page, link: last, before: before.slice(0, -1) });
  const close = () => onClose(isCovering(pane.current!));
  useEscapeFrom(pane, goBack ?? close);

  function go(next: string) {
    if (!isShowable(readPlace(next))) location.hash = next;
    else if (next !== link) onChange({ ...page, link: next, before: [...before, link] });
  }

  function onClick(event: MouseEvent) {
    const next = event.target instanceof Element && event.target.closest('a[href^="#"]:not(.own-page)');
    // With these keys, the browser opens it elsewhere.
    if (!next || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(next.getAttribute("href")!);
  }

  const nameThing = ({ link, title }: ShownThing) => title || nameOf(readPlace(link));
  const known = found.find((each) => each.link === link);
  const others = known ? found.filter((each) => each !== known) : [];
  return renderPage(place, (title = known && nameThing(known), content) => {
    const name = title || nameOf(place);
    return (
      <aside className="half panel pane beside shown" aria-label={name} ref={pane} onClickCapture={onClick}>
        <Edge of="file" />
        <header>
          {goBack && (
            <button type="button" className="plain" title={`${project.back} (Esc)`} onClick={goBack}>
              {project.back}
            </button>
          )}
          <h2 title={name}>{name}</h2>
          <a className="icon own-page" href={link} aria-label={texts.ownPage} title={texts.ownPage}>
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
              <path d="M9.5 3H13v3.5M13 3L7.5 8.5M6.5 4H3v9h9V9.5" />
            </svg>
          </a>
          <button type="button" className="icon" aria-label={texts.close} title={`${texts.close} (Esc)`} onClick={close}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
        </header>
        {others.length > 0 && (
          <p className="others">
            <span className="dim">{texts.others}</span>
            {others.map((each) => (
              <button key={each.link} type="button" className="plain" onClick={() => onChange({ ...page, link: each.link })}>
                {nameThing(each)}
              </button>
            ))}
          </p>
        )}
        <GoContext value={go}>
          <Pointing offer={offer} open={link} title={name} view={pane}>
            {content}
          </Pointing>
        </GoContext>
      </aside>
    );
  });
}

type PointingProps = Parameters<typeof usePointer>[0] & { children: ReactNode };

/** What of the page the user can call "this" */
function Pointing({ children, ...pointing }: PointingProps) {
  return <PointContext value={usePointer(pointing)}>{children}</PointContext>;
}
