import { useEffect, useId, useRef, useState } from "react";
import type { BrowserTab, BrowserView, BrowserWish } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { fetchBrowserLog, pickPart, toProblem, wishBrowser } from "./api.ts";
import { useNativePage } from "./desktop.ts";
import { Edge } from "./Edge.tsx";
import { Face } from "./Face.tsx";
import { useTexts } from "./language.ts";
import { shortAddress, type AddPart } from "./parts.ts";
import type { Person } from "./people.ts";
import { useEscape } from "./useEscape.ts";

const LOG_AGAIN_MS = 1000;
/** How wide a tablet and a phone are */
const TABLET = 768;
const PHONE = 390;

/** An address that the user is writing, in a tab or in a new one */
type Draft = { tab: string | undefined; text: string; problem?: Problem };

/** A new tab before it has a page. `sentFrom` is the tab that stood in front when the user sent the address. */
type Adding = { sentFrom?: string };

type Props = {
  chatId: string;
  /** null while nothing is open */
  browser: BrowserView | null;
  /** Who works in this conversation */
  person: Person;
  /** Whether a reply is in progress */
  running: boolean;
  /** Whether the reply waits for the user's answer to a question */
  isAsking: boolean;
  /** Says that the user has signed in. Only there while the agent waits for that */
  onSignedIn?: () => void;
  /** Adds a part of a page to the message */
  onAdd: AddPart;
  onClose: () => void;
  onError: (error: unknown) => void;
};

/** The browser beside the conversation, for the user and the agent */
export function BrowserPane({ chatId, browser, person, running, isAsking, onSignedIn, onAdd, onClose, onError }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.browser;
  const menu = useId();
  const place = useRef<HTMLDivElement>(null);
  const [showsLog, setShowsLog] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Once its page is on the way, it is a tab like the others.
  const isAdding = adding !== null && (!adding.sentFrom || adding.sentFrom === browser?.front);
  const tab = isAdding ? undefined : browser?.tabs.find(({ id }) => id === browser.front);
  const page = tab?.problem ? null : (tab?.page ?? null);
  const still = useNativePage(page, place);
  /** Set while the user is about to press the part of the page that their message is about. Ending it ends that */
  const [picking, setPicking] = useState<AbortController | null>(null);
  // It is about the page that was there when it began.
  useEffect(() => () => picking?.abort(), [picking, page]);
  useEscape(() => (picking ? picking.abort() : onClose()));
  /** What is written in another tab stays there. */
  const written = draft?.tab === tab?.id ? draft : null;

  const step = browser?.step ?? null;
  const isHere = tab !== undefined && browser?.at === tab.id;
  const isStarting = tab?.webApp != null && step?.kind === "start";
  const nameOf = ({ webApp, title, url }: BrowserTab) => webApp ?? (title || URL.parse(url)?.host || texts.empty);
  const wish = (wanted: BrowserWish) => void wishBrowser(chatId, wanted).catch(onError);

  function open() {
    const text = written?.text.trim();
    setDraft(null);
    if (!text) return;
    const sent = isAdding ? { sentFrom: browser?.front } : null;
    if (sent) setAdding(sent);
    // Until the answer comes, the user can have begun with another tab.
    const go = (to: Adding | null) => setAdding((adding) => (adding === sent ? to : adding));
    wishBrowser(chatId, { do: "open", tab: tab?.id ?? null, address: text }).then(
      () => go(null),
      (error) => {
        go(sent && {});
        // The user can correct it.
        setDraft((draft) => draft ?? { tab: tab?.id, text, problem: toProblem(error) });
      },
    );
  }

  async function pick() {
    const begun = new AbortController();
    setPicking(begun);
    try {
      const part = await pickPart(chatId, tab!.id, begun.signal);
      if (!part) return;
      const { page: path, at, text } = part;
      onAdd({ file: { path, title: shortAddress(path) }, at, text, writer: null });
      // The press has moved the keyboard to the page, and what follows is the message.
      window.desktop?.focus();
    } catch (error) {
      if (!begun.signal.aborted) onError(error);
    } finally {
      setPicking(null);
    }
  }

  /** What goes on on the page. Undefined if there is nothing to say */
  function describe(): string | undefined {
    if (picking) return texts.picking;
    if (onSignedIn && isHere) return texts.signIn(person.name);
    if (browser?.taken) return texts.taken(person.name);
    if (running && isHere) {
      const does = step ? texts.steps[step.kind](step.on) : texts.working;
      return texts.does(person.name, isAsking ? texts.asking : does);
    }
    return tab?.webApp && page && !running ? texts.free(person.name) : undefined;
  }
  const doing = describe();

  return (
    <aside className="panel pane beside browser" aria-label={texts.label}>
      <Edge of="file" />
      <nav aria-label={texts.tabs}>
        {browser?.tabs.map((one) => (
          <span key={one.id}>
            <button
              type="button"
              aria-current={one === tab}
              title={nameOf(one)}
              onClick={() => {
                setAdding(null);
                wish({ do: "show", tab: one.id });
              }}
            >
              {nameOf(one)}
            </button>
            <button
              type="button"
              className="icon"
              aria-label={texts.closeTab(nameOf(one))}
              title={texts.closeTab(nameOf(one))}
              onClick={() => wish({ do: "close", tab: one.id })}
            >
              ×
            </button>
          </span>
        ))}
        {!tab && (
          <span>
            <button type="button" aria-current={true}>
              {texts.empty}
            </button>
            {isAdding && (
              <button
                type="button"
                className="icon"
                aria-label={texts.closeTab(texts.empty)}
                title={texts.closeTab(texts.empty)}
                onClick={() => setAdding(null)}
              >
                ×
              </button>
            )}
          </span>
        )}
        {tab && (
          <Tool label={texts.newTab} onPress={() => setAdding({})}>
            <path d="M8 3v10M3 8h10" />
          </Tool>
        )}
        <Tool label={texts.close} hint="Esc" onPress={onClose}>
          <path d="M3 3l10 10M13 3L3 13" />
        </Tool>
      </nav>
      <header>
        <Tool label={texts.back} disabled={!tab?.canGoBack} onPress={() => wish({ do: "back", tab: tab!.id })}>
          <path d="M10 3L5 8l5 5" />
        </Tool>
        <Tool label={texts.forward} disabled={!tab?.canGoForward} onPress={() => wish({ do: "forward", tab: tab!.id })}>
          <path d="M6 3l5 5-5 5" />
        </Tool>
        <Tool label={texts.reload} disabled={!tab?.page} onPress={() => wish({ do: "reload", tab: tab!.id })}>
          <path d="M12.500 6A5 5 0 1 0 13 8.700M12.800 2.800V6H9.600" />
        </Tool>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            open();
          }}
        >
          <input
            key={tab?.id}
            type="text"
            aria-label={texts.address}
            placeholder={texts.addressHint}
            autoFocus={!tab}
            disabled={tab?.webApp != null && !page}
            value={written?.text ?? shortAddress(tab?.url ?? "")}
            spellCheck={false}
            autoComplete="off"
            onChange={({ target }) => setDraft({ tab: tab?.id, text: target.value })}
            onFocus={({ target }) => target.select()}
            onBlur={() => tab && setDraft(null)}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing || !written) return;
              // Otherwise it closes the pane.
              event.preventDefault();
              setDraft(null);
            }}
          />
        </form>
        <button
          type="button"
          className="plain"
          aria-pressed={picking !== null}
          disabled={!page || (running && isHere)}
          onClick={() => (picking ? picking.abort() : void pick())}
        >
          {picking ? texts.stopPicking : texts.pick}
        </button>
        <select
          aria-label={texts.width}
          title={texts.width}
          disabled={!page}
          value={tab?.width ?? ""}
          onChange={({ target }) => wish({ do: "width", tab: tab!.id, width: Number(target.value) || null })}
        >
          <option value="">{texts.full}</option>
          <option value={TABLET}>{texts.tablet}</option>
          <option value={PHONE}>{texts.phone}</option>
          {tab?.width != null && ![TABLET, PHONE].includes(tab.width) && <option>{tab.width}</option>}
        </select>
        <button
          type="button"
          className="icon"
          aria-label={texts.more}
          title={texts.more}
          disabled={!tab?.url && !tab?.webApp}
          popoverTarget={menu}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M3.500 8h.01M8 8h.01M12.500 8h.01" />
          </svg>
        </button>
        <div id={menu} popover="auto" className="hand-over" onClick={({ currentTarget }) => currentTarget.hidePopover()}>
          {tab?.webApp ? (
            <>
              <button type="button" onClick={() => setShowsLog(!showsLog)}>
                {showsLog ? texts.closeLog : texts.log}
              </button>
              {page && (
                <button type="button" onClick={() => wish({ do: "stop", tab: tab.id })}>
                  {texts.stop}
                </button>
              )}
            </>
          ) : (
            <button type="button" onClick={() => window.open(tab?.url, "_blank", "noopener")}>
              {texts.openOutside}
            </button>
          )}
        </div>
      </header>
      {written?.problem && (
        <p className="alert" role="alert">
          {explain(allTexts, written.problem)}
        </p>
      )}
      <div className="place" ref={place}>
        {still && <img src={still} alt="" />}
        {!tab && (
          <div className="ended">
            <h2>{texts.empty}</h2>
            <p className="dim">{texts.emptyHint(person.name)}</p>
          </div>
        )}
        {tab?.webApp && !page && (
          <div className="ended">
            <h2>{isStarting ? texts.isStarting(tab.webApp) : texts.hasStopped(tab.webApp)}</h2>
            {!isStarting && (
              <>
                <p className="dim">{texts.endedHint}</p>
                <button type="button" onClick={() => wish({ do: "start", tab: tab.id })}>
                  {texts.start}
                </button>
              </>
            )}
          </div>
        )}
        {tab?.problem && (
          <div className="ended">
            <h2>{texts.failed}</h2>
            <p className="dim">{tab.problem}</p>
            <button type="button" onClick={() => wish({ do: "reload", tab: tab.id })}>
              {texts.reload}
            </button>
          </div>
        )}
      </div>
      {showsLog && tab?.webApp && <Log chatId={chatId} onError={onError} />}
      {/* Below the page and always there, so that it moves nothing under the mouse */}
      <div className="acting" role="status" hidden={!doing}>
        <Face shape={person.shape} />
        <span title={doing}>{doing}</span>
        {onSignedIn || browser?.taken ? (
          <button type="button" className="main" onClick={onSignedIn ?? (() => wish({ do: "give" }))}>
            {texts.giveBack(person.name)}
          </button>
        ) : (
          running &&
          !picking &&
          page && (
            <button type="button" onClick={() => wish({ do: "take", tab: tab!.id })}>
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
  const texts = useTexts().browser;
  const [log, setLog] = useState("");
  const end = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = true;
    const load = async () => {
      const text = await fetchBrowserLog(chatId);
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
