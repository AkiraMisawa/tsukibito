import type { BrowserView } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

type Props = {
  /** What is open: a web app by the name of its repository, or a site */
  open: { webApp: string } | { site: string };
  /** null once nothing is open there any more */
  browser: BrowserView | null;
  /** Shows it beside the conversation. Missing if it can't be shown there, or is already */
  onOpen?: () => void;
};

/** What was opened in the browser, in the conversation, and whether a web app still runs */
export function BrowserLine({ open, browser, onOpen }: Props) {
  const texts = useTexts().browser;
  return (
    <div className="browser-line">
      <span>
        {"site" in open ? (
          <>
            {texts.site} <b>{open.site}</b>
          </>
        ) : (
          <>
            {texts.webApp} <b>{open.webApp}</b> <span className="dim">{texts[stateOf(browser)]}</span>
          </>
        )}
      </span>
      {browser && onOpen && (
        <button type="button" onClick={onOpen}>
          {texts.open}
        </button>
      )}
    </div>
  );
}

function stateOf(browser: BrowserView | null): "starting" | "running" | "stopped" {
  if (browser?.step?.kind === "start") return "starting";
  return browser?.tabs.some(({ webApp, page }) => webApp !== null && page !== null) ? "running" : "stopped";
}
