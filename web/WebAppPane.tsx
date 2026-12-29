import { useEffect, useId, useRef, useState } from "react";
import type { WebAppView, WebAppWish } from "../shared/chat.ts";
import { fetchWebAppLog, wishWebApp } from "./api.ts";
import { useNativePage } from "./desktop.ts";
import { Edge } from "./Edge.tsx";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import type { Person } from "./people.ts";
import { useEscape } from "./useEscape.ts";

const LOG_AGAIN_MS = 1000;
/** How wide a tablet and a phone are */
const TABLET = 768;
const PHONE = 390;

type Props = {
  chatId: string;
  webApp: WebAppView;
  /** Who tries it */
  person: Person;
  /** Whether a reply is in progress */
  running: boolean;
  onClose: () => void;
  onError: (error: unknown) => void;
};

/** The web app that an expert tries, beside the conversation. The user can use it, too. */
export function WebAppPane({ chatId, webApp, person, running, onClose, onError }: Props) {
  const texts = useTexts().webApp;
  const { page, name, address, path, canGoBack, canGoForward, width, step, taken } = webApp;
  const menu = useId();
  const place = useRef<HTMLDivElement>(null);
  const still = useNativePage(page, place);
  const [showsLog, setShowsLog] = useState(false);
  /** What the user is writing as the address */
  const [draft, setDraft] = useState<string | null>(null);
  useEscape(onClose);

  const host = address.replace(/^https?:\/\//, "");
  const wish = (wanted: WebAppWish) => void wishWebApp(chatId, wanted).catch(onError);
  const isStarting = step?.kind === "start";

  function open() {
    const wanted = (draft ?? path).trim();
    setDraft(null);
    wish({ do: "open", path: wanted.startsWith(host) ? `http://${wanted}` : wanted });
  }

  /** What goes on on the page. Undefined if there is none */
  function describe(): string | undefined {
    if (taken) return texts.taken(person.name);
    if (running) return texts.does(person.name, step ? texts.steps[step.kind](step.on) : texts.working);
    return page ? texts.free(person.name) : undefined;
  }
  const doing = describe();

  return (
    <aside className="panel pane beside web-app" aria-label={texts.title(name)}>
      <Edge of="file" />
      <header>
        <Tool label={texts.back} disabled={!canGoBack || !page} onPress={() => wish({ do: "back" })}>
          <path d="M10 3L5 8l5 5" />
        </Tool>
        <Tool label={texts.forward} disabled={!canGoForward || !page} onPress={() => wish({ do: "forward" })}>
          <path d="M6 3l5 5-5 5" />
        </Tool>
        <Tool label={texts.reload} disabled={!page} onPress={() => wish({ do: "reload" })}>
          <path d="M12.500 6A5 5 0 1 0 13 8.700M12.800 2.800V6H9.600" />
        </Tool>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            open();
          }}
        >
          <input
            type="text"
            aria-label={texts.address}
            disabled={!page}
            value={draft ?? (page ? host + path : "")}
            spellCheck={false}
            autoComplete="off"
            onChange={({ target }) => setDraft(target.value)}
            onFocus={({ target }) => target.select()}
            onBlur={() => setDraft(null)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing || draft === null) return;
              // Otherwise it closes the pane.
              event.preventDefault();
              setDraft(null);
            }}
          />
        </form>
        <select
          aria-label={texts.width}
          title={texts.width}
          disabled={!page}
          value={width ?? ""}
          onChange={({ target }) => wish({ do: "width", width: Number(target.value) || null })}
        >
          <option value="">{texts.full}</option>
          <option value={TABLET}>{texts.tablet}</option>
          <option value={PHONE}>{texts.phone}</option>
          {width !== null && ![TABLET, PHONE].includes(width) && <option>{width}</option>}
        </select>
        <button type="button" className="icon" aria-label={texts.more} title={texts.more} popoverTarget={menu}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3.500 8h.01M8 8h.01M12.500 8h.01" />
          </svg>
        </button>
        <div id={menu} popover="auto" className="hand-over" onClick={({ currentTarget }) => currentTarget.hidePopover()}>
          <button type="button" onClick={() => setShowsLog(!showsLog)}>
            {showsLog ? texts.closeLog : texts.log}
          </button>
          {page && (
            <button type="button" onClick={() => wish({ do: "stop" })}>
              {texts.stop}
            </button>
          )}
        </div>
        <Tool label={texts.close} hint="Esc" onPress={onClose}>
          <path d="M3 3l10 10M13 3L3 13" />
        </Tool>
      </header>
      <div className="place" ref={place}>
        {still && <img src={still} alt="" />}
        {!page && (
          <div className="ended">
            <h2>{isStarting ? texts.isStarting(name) : texts.hasStopped(name)}</h2>
            {!isStarting && (
              <>
                <p className="dim">{texts.endedHint}</p>
                <button type="button" onClick={() => wish({ do: "start" })}>
                  {texts.start}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {showsLog && <Log chatId={chatId} onError={onError} />}
      {/* Below the page and always there, so that it moves nothing under the mouse */}
      <div className="acting" role="status" hidden={!doing}>
        <Face shape={person.shape} />
        <span title={doing}>{doing}</span>
        {taken ? (
          <button type="button" className="main" onClick={() => wish({ do: "give" })}>
            {texts.giveBack(person.name)}
          </button>
        ) : (
          running &&
          page && (
            <button type="button" onClick={() => wish({ do: "take" })}>
              {texts.take}
            </button>
          )
        )}
      </div>
    </aside>
  );
}

type ToolProps = {
  label: string;
  /** The key that does the same */
  hint?: string;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
};

function Tool({ label, hint, disabled, onPress, children }: ToolProps) {
  const title = hint ? `${label} (${hint})` : label;
  return (
    <button type="button" className="icon" aria-label={label} title={title} disabled={disabled} onClick={onPress}>
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

/** What the server says, as it comes */
function Log({ chatId, onError }: Pick<Props, "chatId" | "onError">) {
  const texts = useTexts().webApp;
  const [log, setLog] = useState("");
  const end = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = true;
    const load = async () => {
      const text = await fetchWebAppLog(chatId);
      if (!current) return;
      setLog(text);
      timer = setTimeout(() => void load().catch(onError), LOG_AGAIN_MS);
    };
    void load().catch(onError);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [chatId]);

  useEffect(() => {
    end.current!.scrollTop = end.current!.scrollHeight;
  }, [log]);

  return (
    <section className="log" aria-label={texts.log}>
      <pre ref={end}>{log || texts.noLog}</pre>
    </section>
  );
}
