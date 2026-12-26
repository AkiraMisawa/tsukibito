import type { ReactNode } from "react";
import type { ChatSummary } from "../shared/chat.ts";
import { Face } from "./Face.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople, type Person } from "./people.ts";
import { expertLink, pageLink } from "./place.ts";
import { byUrgency, describeProgress, isOpen, needsUser } from "./requests.ts";
import { ChatChip } from "./State.tsx";

const MAX_OPEN = 8;
const MAX_EARLIER = 5;

type Props = {
  /** Who speaks. tsukibito, or an expert about its own requests */
  person: Person;
  chats: ChatSummary[];
  /** The first sentence. How much needs a decision if not given */
  greeting?: string;
  /** What else to say */
  children?: ReactNode;
};

/** What there is before a new conversation: one message about what is open */
export function StartPage({ person, chats, greeting, children }: Props) {
  const texts = useTexts();
  const language = useLanguage();
  const people = usePeople();
  const own = chats.filter(({ request }) => (request?.expert ?? null) === person.id);
  const open = byUrgency((person.id ? own : chats).filter(isOpen));
  const earlier = own.filter((chat) => !isOpen(chat)).slice(0, MAX_EARLIER);
  // An expert that can't be read has no description.
  const sentence = greeting ?? texts.home.decisions(open.filter(needsUser).length);
  const now = new Date().toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });

  const list = (chats: ChatSummary[]) => (
    <ul className="brief">
      {chats.map((chat) => (
        <li key={chat.id}>
          <ChatChip chat={chat} />{" "}
          {describeProgress(chat, people(chat.request?.expert).name, texts)}
        </li>
      ))}
    </ul>
  );

  return (
    <main>
      <div className="column">
        <p className="when">{now}</p>
        <div className="line">
          <Face shape={person.shape} />
          <div>
            <p className="name">{person.name}</p>
            {sentence && <p>{sentence}</p>}
            {children}
            {open.length > 0 && list(open.slice(0, MAX_OPEN))}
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
      </div>
    </main>
  );
}
