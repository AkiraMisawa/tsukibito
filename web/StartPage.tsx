import { Fragment, type ReactNode } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import type { Project } from "../shared/projects.ts";
import { Face } from "./Face.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople, workerOn, type Person } from "./people.ts";
import { expertLink, pageLink } from "./place.ts";
import { byUrgency, describeProgress, isOpen, needsUser } from "./requests.ts";
import { ChatChip } from "./State.tsx";

const MAX_OPEN = 8;
const MAX_EARLIER = 5;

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

/** What there is before a new conversation */
export function StartPage(props: Props) {
  const now = new Date().toLocaleString(useLanguage(), { dateStyle: "medium", timeStyle: "short" });
  return (
    <main>
      <div className="column">
        <p className="when">{now}</p>
        <StartLine {...props} />
      </div>
    </main>
  );
}

/** One message about what is open */
export function StartLine({ person, chats, projects, proposals = 0, greeting, children }: Props) {
  const texts = useTexts();
  const people = usePeople();
  const own = chats.filter(({ request }) => (request?.expert ?? null) === person.id);
  const open = byUrgency((person.id ? own : chats).filter((chat) => isOpen(chat) && !chat.request?.helps));
  // tsukibito's conversations about a project stand on the page of the project, and the ongoing one above.
  const earlier = own
    .filter((chat) => !isOpen(chat) && (person.id || !(chat.project || chat.part)))
    .slice(0, MAX_EARLIER);
  // An expert that can't be read has no description.
  const sentence = greeting ?? texts.home.decisions(open.filter(needsUser).length + proposals);

  const list = (chats: ChatSummary[]) => (
    <ul className="brief">
      {chats.map((chat) => (
        <li key={chat.id}>
          <ChatChip chat={chat} />{" "}
          {describeProgress(chat, people(workerOn(chat.request)).name, projects, texts)}
        </li>
      ))}
    </ul>
  );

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
