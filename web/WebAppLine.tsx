import type { WebAppView } from "../shared/chat.ts";
import { useTexts } from "./language.ts";

type Props = {
  name: string;
  /** null once nothing can start it again but the expert */
  webApp: WebAppView | null;
  /** Shows it beside the conversation. Missing if it can't be shown there, or is already */
  onOpen?: () => void;
};

/** Whether the web app that an expert has started still runs, in the conversation */
export function WebAppLine({ name, webApp, onOpen }: Props) {
  const texts = useTexts().webApp;
  const isStarting = webApp?.step?.kind === "start";
  return (
    <div className="web-app-line">
      <span>
        {texts.line} <b>{name}</b>{" "}
        <span className="dim">{isStarting ? texts.starting : webApp?.page ? texts.running : texts.stopped}</span>
      </span>
      {webApp && onOpen && (
        <button type="button" onClick={onOpen}>
          {texts.open}
        </button>
      )}
    </div>
  );
}
