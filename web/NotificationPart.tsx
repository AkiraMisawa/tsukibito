import type { ChatSummary } from "../shared/chat.ts";
import { notifyRequests, type NotifyRequests, type Project, type ProjectDraft } from "../shared/projects.ts";
import { formatMoment } from "./dates.ts";
import { Face } from "./Face.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { describeNews, newsOf, wantsNews } from "./news.ts";
import { AllowNotifications } from "./AllowNotifications.tsx";
import { usePeople, workerOn } from "./people.ts";
import { chatLink } from "./place.ts";
import { Row } from "./Row.tsx";

/** How many conversations show what the choice means */
const MAX_EXAMPLES = 6;

type Props = {
  project: Project;
  /** All conversations of the project, newest first */
  chats: ChatSummary[];
  onChange: (change: Partial<ProjectDraft>) => Promise<unknown>;
};

/** Which news of a project reach the user while they look at something else */
export function NotificationPart({ project, chats, onChange }: Props) {
  const allTexts = useTexts();
  const texts = allTexts.notifications;
  const language = useLanguage();
  const people = usePeople();
  const { notify } = project;
  const examples = chats
    .filter((chat) => newsOf(chat).question || newsOf(chat).end)
    .slice(0, MAX_EXAMPLES);
  const count = examples.filter((chat) => wantsNews(chat, project)).length;

  const toggle = (key: "notify" | "notifyManager", label: string, disabled = false) => (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={project[key]}
      disabled={disabled}
      onClick={() => void onChange({ [key]: !project[key] })}
    />
  );

  return (
    <>
      <section>
        <p className="small dim">{texts.hint}</p>
        <AllowNotifications />
        <Row name={texts.all}>{toggle("notify", texts.all)}</Row>
        <Row name={texts.manager} hint={texts.managerHint}>
          {toggle("notifyManager", texts.manager, !notify)}
        </Row>
        <Row name={texts.requests} hint={texts.requestsHint}>
          <select
            aria-label={texts.requests}
            value={project.notifyRequests}
            disabled={!notify}
            onChange={({ target }) => void onChange({ notifyRequests: target.value as NotifyRequests })}
          >
            {notifyRequests.map((each) => (
              <option key={each} value={each}>
                {texts.choices[each]}
              </option>
            ))}
          </select>
        </Row>
      </section>
      {examples.length > 0 && (
        <section>
          <h2>{texts.preview}</h2>
          <p className="small dim">{texts.count(count, examples.length)}</p>
          <ul className="examples">
            {examples.map((chat) => {
              const { name, shape } = people(workerOn(chat.request));
              const isSent = wantsNews(chat, project);
              return (
                <li key={chat.id}>
                  <a className="item with-face" href={chatLink(chat.id)}>
                    <Face shape={shape} />
                    <span>
                      <b>{chat.title}</b>
                      <small>{describeNews(chat, allTexts)}</small>
                      <small>
                        {allTexts.project.writtenBy(name, formatMoment(chat.updatedAt, language))}
                      </small>
                    </span>
                    <span className={isSent ? "chip working" : "chip queued"}>
                      {isSent ? texts.sent : texts.held}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
