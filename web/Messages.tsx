import {
  Fragment,
  lazy,
  memo,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { Brief } from "../shared/brief.ts";
import { startsReply, type Message, type RequestResult, type Trial } from "../shared/chat.ts";
import type { AddedPart } from "../shared/inquiries.ts";
import type { SavedFile } from "../shared/projects.ts";
import { ChangeLine } from "./ChangeView.tsx";
import { OpenedLine } from "./OpenedLine.tsx";
import { Face } from "./Face.tsx";
import { FileName } from "./FileName.tsx";
import { useTexts } from "./language.ts";
import { NamedFilesContext, type NamedFilesValue } from "./namedFiles.ts";
import { nameLines, readable, shortAddress } from "./parts.ts";
import { useTaskTexts } from "./taskTexts.ts";
import { usePeople, type Person } from "./people.ts";
import { QuoteButton } from "./QuoteButton.tsx";
import { ReplyContext, type Said } from "./replies.ts";
import { ReplyText } from "./ReplyText.tsx";
import { useKept } from "./useWayBack.ts";

const GraphView = lazy(() => import("./GraphView.tsx"));

const FOLLOW_DISTANCE_PX = 80;
/** Room above the start of what the user reads from its start */
const QUESTION_MARGIN_PX = 16;

/** What is at the top of the view: a part of the conversation, and how much of it is above */
type Spot = { index: number; above: number };

/** Returns where the file is then, or null if it didn't work. */
type Keep = (name: string) => Promise<string | null>;

type Props = {
  /** Names the conversation */
  place: string;
  /** What its messages name */
  named: NamedFilesValue;
  /** Whether it stands beside another conversation, which is what the page is about */
  inPane: boolean;
  /** All of the thread, also what was said before someone else took over */
  messages: Message[];
  /** Who replies */
  person: Person;
  running: boolean;
  /** What is happening, while a reply is in progress */
  activity: string | null;
  /** Who wrote the first message, if not the user. For work that started by itself, what started it */
  opening: Person | { event: string } | null;
  /** Called when the user presses something, before a link leads them away. */
  onFollow: (event: MouseEvent) => void;
  /** Shows a request to an expert */
  renderRequest: (message: Message) => ReactNode;
  /** Shows what an expert has answered */
  renderResult: (result: RequestResult) => ReactNode;
  /** Shows a result where it was saved */
  renderFile: (saved: SavedFile) => ReactNode;
  /** Shows a web app or a site that was opened here. */
  renderOpened: (message: Message) => ReactNode;
  /** Shows what was tried in a web app. */
  renderTrials: (trials: Trial[]) => ReactNode;
  /** Shows the steps of the work where they were named */
  renderSteps: (message: Message) => ReactNode;
  /** Shows what has to hold before the work counts as done, where it was named */
  renderConditions: (list: string) => ReactNode;
  /** Shows what tsukibito has changed about the user's tasks */
  renderEdits: (message: Message) => ReactNode;
  /** The same for the app */
  renderAppEdits: (message: Message) => ReactNode;
  /** Shows what of the app it has opened beside the conversation */
  renderShown: (message: Message) => ReactNode;
  /** Shows what tsukibito has told at the beginning of a day */
  renderBrief: (brief: Brief) => ReactNode;
  /** What the app knows about a reply, below its last message */
  renderNotes: (message: Message) => ReactNode;
  /** What goes to the model later: messages, and results that are on the screen already */
  queue: Message[];
  /** Why the messages wait */
  queueNote: string;
  onTakeBack: (message: Message) => void;
  /** Puts an attached file into the project. Not set if there is none */
  onKeep?: Keep;
  /** Changes when the user sends a message */
  sent: number;
  /** Cards and replies, each at the place where it came */
  placed: Placed[];
  /** How many questions to the user there are */
  questions: number;
  /** Shows what was said before. Not set if all of it is on the screen */
  onEarlier?: () => void;
  /** The questions that have to be answered first, which come last */
  children: ReactNode;
};

/** Something in the conversation that is no message of it */
export type Placed = {
  id: string;
  /** How many messages the user had sent before it. Not set if it is new */
  after?: number;
  /** ISO 8601 */
  at: string;
  content: ReactNode;
};

export function Messages(props: Props) {
  const { place, named, onFollow, inPane, person, running, activity, opening, questions, children } = props;
  const { renderRequest, renderResult, renderFile, renderOpened, renderTrials } = props;
  const { renderSteps, renderConditions, renderEdits, renderAppEdits, renderShown, renderBrief, renderNotes } = props;
  const { queue, queueNote, onTakeBack, onKeep, sent, placed, onEarlier } = props;
  const messages = props.messages.filter((_, index, all) => !isSavedAgain(all, index));
  const allTexts = useTexts();
  const texts = allTexts.chats;
  const people = usePeople();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  /** Where the user goes on reading, until they scroll. Not set if they haven't come back from the settings */
  const spot = useRef(useKept(`${place} spot`, readSpot));
  const following = useRef(!spot.current);
  const lastTop = useRef(0);
  const asked = useRef(0);
  /** What the user has seen first when they asked for what was before */
  const first = useRef<{ element: Element; top: number }>(undefined);

  // Scrolls with new text only while the end is in view, not while the user reads back.
  function follow() {
    // The user may have scrolled just now. The browser reports it later.
    noticeScroll();
    if (spot.current) scrollToSpot(spot.current);
    else if (following.current) scrollToEnd();
  }

  function readSpot(): Spot | undefined {
    if (following.current) return undefined;
    const { top } = scroller.current!.getBoundingClientRect();
    const parts = [...content.current!.children].map((part) => part.getBoundingClientRect());
    const index = parts.findIndex(({ bottom }) => bottom > top);
    return index === -1 ? undefined : { index, above: top - parts[index]!.top };
  }

  /** What is above can still get longer, for example when a graph appears. */
  function scrollToSpot({ index, above }: Spot) {
    const part = content.current!.children[index];
    if (!part) return;
    const element = scroller.current!;
    element.scrollBy({ top: part.getBoundingClientRect().top - element.getBoundingClientRect().top + above });
    lastTop.current = element.scrollTop;
  }

  function scrollToEnd() {
    const element = scroller.current!;
    element.scrollTo({ top: element.scrollHeight });
    lastTop.current = element.scrollTop;
  }

  useEffect(follow, [props.messages, queue, activity]);

  function showEarlier() {
    const element = content.current!.querySelector(":scope > :not(.earlier)")!;
    first.current = { element, top: element.getBoundingClientRect().top };
    following.current = false;
    spot.current = undefined;
    onEarlier!();
  }

  // What the user was reading stays in its place when something comes above it.
  useLayoutEffect(() => {
    if (!first.current?.element.previousElementSibling?.matches(":not(.earlier)")) return;
    const { element, top } = first.current;
    first.current = undefined;
    scroller.current!.scrollBy({ top: element.getBoundingClientRect().top - top });
    lastTop.current = scroller.current!.scrollTop;
  }, [props.messages]);

  // Whoever sends a message wants to see the reply.
  useLayoutEffect(() => {
    const begin = [...content.current!.children].findIndex((part) => part.matches(".part-line.next"));
    if (sent === 0 && begin >= 0) spot.current ??= { index: begin, above: -QUESTION_MARGIN_PX };
    if (sent === 0 && spot.current) return;
    spot.current = undefined;
    following.current = true;
    scrollToEnd();
  }, [sent]);

  // The user reads a long question from its start, and scrolls to the buttons at its end.
  useLayoutEffect(() => {
    const isNew = questions > asked.current;
    asked.current = questions;
    const question = [...content.current!.querySelectorAll(".approval")].at(-1);
    if (!isNew || !question || !following.current) return;
    scrollToEnd();
    const element = scroller.current!;
    const start = question.getBoundingClientRect().top - element.getBoundingClientRect().top;
    if (start >= QUESTION_MARGIN_PX) return;
    element.scrollBy({ top: start - QUESTION_MARGIN_PX });
    lastTop.current = element.scrollTop;
    following.current = false;
  }, [questions]);

  // Keeps the end in view when a graph appears, the input grows or the window shrinks.
  // It ends with the elements. A later end would still report that they are gone.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(follow);
    observer.observe(scroller.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);

  function noticeScroll() {
    const { scrollTop, scrollHeight, clientHeight } = scroller.current!;
    const distance = scrollHeight - scrollTop - clientHeight;
    if (scrollTop !== lastTop.current) spot.current = undefined;
    if (scrollTop < lastTop.current) {
      // Even a little way up means reading back, as a scroll begins small. When the content gets
      // shorter the view moves up by itself, but stays at the end.
      following.current = distance <= 1;
    } else if (scrollTop > lastTop.current && distance < FOLLOW_DISTANCE_PX) {
      following.current = true;
    }
    lastTop.current = scrollTop;
  }

  /** Where the reply is being written. What it shows stands below that */
  const last = messages.findLastIndex(({ shown }) => !shown);
  const renderMessage = (message: Message, index: number) => {
    const { id, role, results } = message;
    if (results) {
      return (
        <Fragment key={id}>
          {/* The same expert can have answered again after a reply of the user. */}
          {results.map((result, at) => (
            <Fragment key={at}>{renderResult(result)}</Fragment>
          ))}
          {role === "user" && placedAt(id).map(renderPlaced)}
          {role === "user" && <OwnMessage message={message} onKeep={onKeep} />}
        </Fragment>
      );
    }
    if (message.role === "user") {
      if (index > 0 || !opening) return <OwnMessage key={message.id} message={message} onKeep={onKeep} />;
      if ("name" in opening) {
        return (
          <Line key={message.id} person={opening}>
            <p className="order">
              <Files names={message.files} chat={message.by?.request} onKeep={onKeep} />
              {message.text}
            </p>
          </Line>
        );
      }
      return <Event key={message.id} title={opening.event} text={message.text} automatic />;
    }
    if (message.role === "feedback") {
      const { began, feedback } = allTexts.pullRequest;
      const { automatic = false } = message;
      return <Event key={message.id} title={automatic ? began : feedback} text={message.text} automatic={automatic} />;
    }
    if (message.handover) {
      const { from, to } = message.handover;
      return (
        <p key={message.id} className="event">
          {texts.handover(people(from).name, people(to).name)}
        </p>
      );
    }
    if (message.role === "part") return <PartLine key={message.id} day={message.text} />;
    if (message.brief) return <Fragment key={message.id}>{renderBrief(message.brief)}</Fragment>;
    if (message.steps) return <Fragment key={message.id}>{renderSteps(message)}</Fragment>;
    if (message.role === "conditions") return <Fragment key={message.id}>{renderConditions(message.id)}</Fragment>;
    if (message.role === "resume") {
      return (
        <p key={message.id} className="event">
          {message.automatic ? texts.goesOn : texts.resumed}
        </p>
      );
    }
    return (
      <Line
        key={message.id}
        person={message.by ? people(message.by.expert) : person}
        goesOn={isSpeaking(messages, index)}
        said={message.role === "assistant" ? message.text : undefined}
        isFormer={!!message.by}
      >
        {message.role === "request" ? (
          renderRequest(message)
        ) : message.saved ? (
          renderFile(message.saved)
        ) : message.role === "webApp" || message.role === "site" ? (
          renderOpened(message)
        ) : message.trials ? (
          renderTrials(message.trials)
        ) : message.edits ? (
          renderEdits(message)
        ) : message.appEdits ? (
          renderAppEdits(message)
        ) : message.shown ? (
          renderShown(message)
        ) : (
          <Reply message={message} writing={running && index === last} />
        )}
      </Line>
    );
  };

  const unsent = queue.filter(({ results }) => !results);
  const own = messages.filter(({ role }) => role === "user").map(({ id }) => id);
  /** What came between two messages of the user. Without a second one it is new. */
  const placedAt = (id: string) => placed.filter(({ after }) => after === own.indexOf(id));
  const news = [
    ...queue.flatMap(({ id, results = [] }) =>
      results.map((result, at) => ({
        id: `${id}-${at}`,
        at: result.at ?? "",
        content: renderResult(result),
      })),
    ),
    ...placed.filter(({ after }) => after === undefined || after >= own.length),
  ].toSorted((a, b) => a.at.localeCompare(b.at));
  const Frame = inPane ? "div" : "main";
  return (
    <NamedFilesContext value={named}>
      <Frame ref={scroller} className="messages" onScroll={noticeScroll}>
        <div className="column" aria-live="polite" ref={content} onClickCapture={onFollow}>
          {onEarlier && (
            <p className="earlier">
              <button type="button" className="plain" onClick={showEarlier}>
                {texts.earlier}
              </button>
            </p>
          )}
          {messages.map((message, index) => (
            <Fragment key={message.id}>
              {/* Results come before what the user has said with them, and before what is about them. */}
              {message.role === "user" && !message.results && placedAt(message.id).map(renderPlaced)}
              {renderMessage(message, index)}
              {renderNotes(message)}
            </Fragment>
          ))}
          {activity && (
            <div className="line activity">
              <Face shape={person.shape} state="working" />
              <p className="dim">{activity}…</p>
            </div>
          )}
          {news.map(renderPlaced)}
          {children}
          {unsent.map((message) => (
            <div key={message.id} className="unsent">
              {renderMessage(message, messages.length)}
              <p className="dim small">
                {queueNote}{" "}
                <button type="button" className="plain" onClick={() => onTakeBack(message)}>
                  {texts.takeBack}
                </button>
              </p>
            </div>
          ))}
        </div>
        <QuoteButton within={content} />
      </Frame>
    </NamedFilesContext>
  );
}

/** Whether the same result is saved once more in the same reply. Only the last one counts then */
function isSavedAgain(messages: Message[], index: number): boolean {
  const file = messages[index]!.saved?.file;
  if (file === undefined) return false;
  const next = messages.findIndex((message, at) => at > index && (startsReply(message) || ["handover", "part"].includes(message.role)));
  const rest = messages.slice(index + 1, next === -1 ? undefined : next);
  return rest.some(({ saved }) => saved?.file === file);
}

function renderPlaced({ id, content }: Pick<Placed, "id" | "content">) {
  return <Fragment key={id}>{content}</Fragment>;
}

/**
 * Whether the face of who replies is shown already for what comes at `index`. The steps and what has
 * to hold have none, because they are no words of anybody.
 */
export function isSpeaking(messages: Message[], index = messages.length): boolean {
  let at = index - 1;
  while (["steps", "conditions"].includes(messages[at]?.role ?? "")) at--;
  const last = messages[at];
  return last !== undefined && !["user", "report", "resume", "feedback", "handover", "part", "brief"].includes(last.role);
}

/**
 * Where the ongoing conversation went on, on another day or with another topic. `isNext` is whether
 * nothing has been said there yet. The user then reads what is below from its start.
 */
export function PartLine({ day, isNext = false }: { day: string; isNext?: boolean }) {
  const { fullDay } = useTaskTexts();
  const texts = useTexts().chats;
  return <p className={isNext ? "part-line next" : "part-line"}>{day ? fullDay(day) : texts.newTopic}</p>;
}

type EventProps = {
  title: string;
  /** What the model got */
  text: string;
  /** Whether work has begun by itself with it */
  automatic: boolean;
};

/** What the app has sent instead of the user */
function Event({ title, text, automatic }: EventProps) {
  return (
    <details className="event">
      <summary>
        {automatic && (
          <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true">
            <path d="M7.2.8L2.2 7h3l-.6 4.2L9.8 5H6.7z" />
          </svg>
        )}
        {title}
      </summary>
      <p className="order">{text}</p>
    </details>
  );
}

type LineProps = {
  person: Person;
  /** Whether the same person has just spoken. The face and the name are then left out */
  goesOn?: boolean;
  /** Which thread it comes from, if not this one */
  topic?: ReactNode;
  /** The words that the user can reply to */
  said?: string;
  /** The request that they belong to, if they stand in a conversation of tsukibito */
  request?: string;
  /** Something about it, beside the name */
  note?: ReactNode;
  /** Whether someone else is in charge of the thread by now */
  isFormer?: boolean;
  children: ReactNode;
};

/** What someone other than the user says */
export function Line({ person: { name, shape }, goesOn = false, topic, said, request, note, isFormer, children }: LineProps) {
  const reply = useContext(ReplyContext);
  const texts = useTexts().replies;
  const about: Omit<Said, "text"> = { name, request: request ?? null, isFormer };
  return (
    <div className="line" data-said={said === undefined ? undefined : JSON.stringify(about)}>
      {topic}
      {goesOn ? <span /> : <Face shape={shape} />}
      <div>
        {!goesOn && (
          <p className="name">
            {name}
            {note && <small className="dim">{note}</small>}
            {reply && said !== undefined && (
              <button
                type="button"
                className="plain reply"
                aria-label={texts.replyTo(name)}
                onClick={() => reply({ ...about, text: said })}
              >
                {texts.reply}
              </button>
            )}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}

function PartText({ part, chat }: { part: AddedPart; chat?: string }) {
  if ("change" in part) {
    return (
      <>
        <b>
          <FileName name={part.gone ? part.change : `${part.change}:${part.lines}`} chat={chat}>
            {nameLines(part.change, part.lines)}
          </FileName>
        </b>
        {/* Whoever wants to see the lines finds them behind the name. */}
        {part.note ? <span title={part.text}>{part.note}</span> : <code>{part.text}</code>}
      </>
    );
  }
  if ("page" in part) {
    return (
      <>
        <b>{shortAddress(part.page)}</b>
        {part.text}
      </>
    );
  }
  if ("open" in part) {
    return (
      <>
        <b>{part.title}</b>
        {readable(part.text ?? "")}
      </>
    );
  }
  return (
    <>
      <b>
        <FileName name={part.file} chat={chat}>
          {part.file.replace(/^files\//, "")}
        </FileName>
      </b>
      {part.text && readable(part.text)}
    </>
  );
}

/** What was open beside the conversation is worth a line only if the user has selected something in it. */
const isShown = (part: AddedPart) => !("open" in part) || part.text !== undefined;

type OwnProps = { message: Pick<Message, "files" | "text" | "quote" | "parts" | "by">; onKeep?: Keep };

export function OwnMessage({ message: { files, text, quote, parts, by }, onKeep }: OwnProps) {
  return (
    <div className={text ? "message user" : "message user no-text"}>
      {quote && (
        <blockquote>
          {quote.from && <b>{quote.from}</b>}
          {quote.text}
        </blockquote>
      )}
      {parts?.filter(isShown).map((part, index) => (
        <blockquote key={index}>
          <PartText part={part} chat={by?.request} />
        </blockquote>
      ))}
      <Files names={files} chat={by?.request} onKeep={onKeep} />
      {text}
    </div>
  );
}

function Files({ names = [], chat, onKeep }: { names?: string[]; chat?: string; onKeep?: Keep }) {
  return names.map((name, index) => (
    <span key={index} className="file">
      <FileName name={name} chat={chat} />
      {onKeep && <KeepButton name={name} onKeep={onKeep} />}
    </span>
  ));
}

/** Puts an attached file into the project, and then leads to it. */
function KeepButton({ name, onKeep }: { name: string; onKeep: Keep }) {
  const texts = useTexts().project.adding;
  const [link, setLink] = useState<string | null>(null);
  if (link) return <a href={link}>{texts.kept}</a>;
  return (
    <button type="button" aria-label={texts.keepFile(name)} onClick={() => void onKeep(name).then(setLink)}>
      {texts.keep}
    </button>
  );
}

type ReplyProps = { message: Message; writing: boolean };

const Reply = memo(function Reply({ message: { text, graph, change, access, by }, writing }: ReplyProps) {
  if (change) return <ChangeLine title={text} change={change} />;
  if (access) return <OpenedLine access={access} />;
  if (graph) {
    return (
      <Suspense fallback={<p className="dim">{text}</p>}>
        <GraphView title={text} graph={graph} />
      </Suspense>
    );
  }
  return (
    <div className="message assistant">
      <ReplyText text={text} writing={writing} chat={by?.request} />
    </div>
  );
});
