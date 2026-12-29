import { Fragment, type ReactNode } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { isOpen, needsUser } from "../shared/chatState.ts";
import type { Project } from "../shared/projects.ts";
import { Face } from "./Face.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople, workerOn, type Person } from "./people.ts";
import { expertLink, pageLink } from "./place.ts";
import { byUrgency, describeProgress } from "./requests.ts";
import { ChatChip } from "./State.tsx";

const MAX_OPEN = 8;
const MAX_EARLIER = 5;

/** What there is before a new conversation, for one that nothing was said in before */
export function StartPage({ children }: { children: ReactNode }) {
  const now = new Date().toLocaleString(useLanguage(), { dateStyle: "medium", timeStyle: "short" });
  return (
    <main>
      <div className="column">
        <p className="when">{now}</p>
        {children}
      </div>
    </main>
  );
}

type ListProps = {
  chats: ChatSummary[];
  projects: Project[];
  /** Whether each says which project it belongs to. Not needed below its name */
  namesProject?: boolean;
  /** Something else about one of them, below it. If it is a card, the question isn't said twice. */
  more?: (chat: ChatSummary) => ReactNode;
};

/** Conversations, and how each stands */
export function ChatList({ chats, projects, namesProject = false, more }: ListProps) {
  const texts = useTexts();
  const people = usePeople();

  function renderChat(chat: ChatSummary) {
    const { name } = people(workerOn(chat.request));
    const project = namesProject && projects.find(({ id }) => id === chat.project)?.name;
    const below = more?.(chat);
    return (
      <li key={chat.id}>
        <ChatChip chat={chat} />{" "}
        <span>
          {project && <span className="dim">{project} · </span>}
          {below && chat.inquiry ? name : describeProgress(chat, name, projects, texts)}
        </span>
        {below}
      </li>
    );
  }

  return <ul className="brief">{chats.map(renderChat)}</ul>;
}

type Props = {
  /** Who speaks. tsukibito, or an expert about its own requests */
  person: Person;
  chats: ChatSummary[];
  projects: Project[];
  /** What needs a decision besides */
  proposals?: number;
  /** The first sentence. How much needs a decision if not given */
  greeting?: string;
  /** What else to say */
  children?: ReactNode;
};

/** One message about what is open */
export function StartLine({ person, chats, projects, proposals = 0, greeting, children }: Props) {
  const texts = useTexts();
  const own = chats.filter(({ request }) => (request?.expert ?? null) === person.id);
  const open = byUrgency((person.id ? own : chats).filter((chat) => isOpen(chat) && !chat.request?.helps));
  // tsukibito's conversations about a project stand on the page of the project, and the ongoing one above.
  const earlier = own
    .filter((chat) => !isOpen(chat) && (person.id || !(chat.project || chat.part)))
    .slice(0, MAX_EARLIER);
  // An expert that can't be read has no description.
  const sentence = greeting ?? texts.home.decisions(open.filter(needsUser).length + proposals);

  const list = (chats: ChatSummary[]) => <ChatList chats={chats} projects={projects} />;

  /** What is open, by project. What needs the user most still comes first. */
  function renderOpen() {
    const shown = open.slice(0, MAX_OPEN);
    if (person.id || !shown.some(({ project }) => project)) return list(shown);
    return [...Map.groupBy(shown, ({ project }) => project)].map(([id, chats]) => (
      <Fragment key={id ?? ""}>
        <h2 className="label">
          {projects.find((project) => project.id === id)?.name ?? texts.project.outside}
        </h2>
        {list(chats)}
      </Fragment>
    ));
  }

  return (
    <div className="line">
      <Face shape={person.shape} />
      <div>
        <p className="name">{person.name}</p>
        {sentence && <p>{sentence}</p>}
        {children}
        {open.length > 0 && renderOpen()}
        {open.length > MAX_OPEN && (
          <a href={person.id ? expertLink(person.id, "requests") : pageLink("requests")}>
            {texts.home.all}
          </a>
        )}
        {earlier.length > 0 && (
          <>
            <h2 className="label">
              {person.id ? texts.home.earlierRequests : texts.home.earlier}
            </h2>
            {list(earlier)}
          </>
        )}
      </div>
    </div>
  );
}
