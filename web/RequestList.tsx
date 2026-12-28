import type { ChatSummary } from "../shared/chat.ts";
import type { Project, ProjectFile } from "../shared/projects.ts";
import { normalize, wordsOf } from "../shared/words.ts";
import { tidyRequest } from "./api.ts";
import { Crew } from "./Crew.tsx";
import { formatAge, formatMoment, MINUTE_MS } from "./dates.ts";
import { Face } from "./Face.tsx";
import { useLanguage, useTexts } from "./language.ts";
import { describeStanding, MadeParts } from "./Made.tsx";
import { crewOf, usePeople } from "./people.ts";
import { chatLink, projectLink } from "./place.ts";
import { describeStep, groupOf, GROUPS, refusedMerge, stateOf, threadsOf, type Group } from "./requests.ts";
import { StateMark } from "./State.tsx";
import { useNow } from "./useNow.ts";

/** How many are shown at first of those that need nobody */
const MAX_ENDED = 5;
const ENDED: Group[] = ["done", "tidied"];
const MAX_RESULTS = 6;

/** How the user looks at the list. It stays while they look at one request. */
export type ListView = {
  words: string;
  /** Name of an expert. Empty for all of them */
  worker: string;
  folded: Group[];
  /** Those that are shown to the end */
  whole: Group[];
};

export const initialListView: ListView = { words: "", worker: "", folded: ["tidied"], whole: [] };

type Props = {
  project: Project;
  /** All conversations of the project, the latest first */
  chats: ChatSummary[];
  /** undefined while they load */
  files?: ProjectFile[];
  /** The conversation beside the list */
  talkId: string | null;
  view: ListView;
  onViewChange: (view: ListView) => void;
  onChange: () => Promise<void>;
  onError: (error: unknown) => void;
};

/** The threads of a project: what each one needs, how it stands, who works on it and what it has made */
export function RequestList(props: Props) {
  const { project, chats, files = [], talkId, view, onViewChange, onChange, onError } = props;
  const texts = useTexts();
  const { list } = texts.project;
  const people = usePeople();
  const now = useNow();
  const requests = threadsOf(chats);
  const others = chats.filter(({ id, request }) => !request && id !== talkId);
  const results = files.filter(({ kind }) => kind === "files");
  /** The thread of each conversation that is a part of one */
  const threads = new Map(requests.flatMap(({ id, request: { parts = [] } }) => parts.map((part) => [part.id, id])));
  const madeBy = Map.groupBy(results, ({ chatId }) => threads.get(chatId!) ?? chatId);
  const namesOf = ({ request }: ChatSummary) => crewOf(request!, people).map(({ name }) => name);
  const workers = [...new Set(requests.flatMap(namesOf))].toSorted();
  const words = wordsOf(view.words);
  // Their last request can be gone by now.
  const worker = workers.includes(view.worker) ? view.worker : "";
  const isSearching = words.length > 0 || worker !== "";

  function isWanted(chat: ChatSummary): boolean {
    const { id, title, request } = chat;
    const { conclusion, pullRequests } = request!;
    const made = [
      ...pullRequests.map((each) => {
        return `${each.repository} #${each.number} ${each.title ?? ""} ${describeStanding(each, texts)}`;
      }),
      ...(madeBy.get(id) ?? []).map(({ title }) => title),
    ];
    const names = namesOf(chat);
    const text = [title, ...names, describeStep(chat, project, texts), conclusion, ...made].join("\n");
    const target = normalize(text);
    return (!worker || names.includes(worker)) && words.every((word) => target.includes(word));
  }

  const groups = Map.groupBy(requests.filter(isWanted), ({ request }) => groupOf(request!));
  const toggle = (key: "folded" | "whole", group: Group) => {
    const chosen = view[key];
    const next = chosen.includes(group) ? chosen.filter((each) => each !== group) : [...chosen, group];
    onViewChange({ ...view, [key]: next });
  };
  const tidy = (id: string, tidied: boolean) => void tidyRequest(id, tidied).then(onChange).catch(onError);

  function renderGroup(group: Group) {
    const members = groups.get(group);
    if (!members) return null;
    const isOpen = isSearching || !view.folded.includes(group);
    const isWhole = isSearching || view.whole.includes(group) || !ENDED.includes(group);
    const shown = isWhole ? members : members.slice(0, MAX_ENDED);
    const hint = group === "waiting" || group === "look" ? list.hints[group] : null;
    return (
      <section key={group} className={`group ${group}`}>
        <h2>
          <button type="button" aria-expanded={isOpen} onClick={() => toggle("folded", group)}>
            {group === "look" || group === "tidied" ? list[group] : texts.states[group]}{" "}
            <span className="dim">{members.length}</span>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 4.5l3 3 3-3" />
            </svg>
          </button>
        </h2>
        {isOpen && hint && <p className="dim small">{hint}</p>}
        {isOpen && (
          <ul>
            {shown.map((chat) => (
              <Row
                key={chat.id}
                chat={chat}
                project={project}
                files={madeBy.get(chat.id) ?? []}
                now={now}
                onTidy={(tidied) => tidy(chat.id, tidied)}
              />
            ))}
          </ul>
        )}
        {isOpen && shown.length < members.length && (
          <button type="button" className="plain" onClick={() => toggle("whole", group)}>
            {list.more(members.length - shown.length)}
          </button>
        )}
      </section>
    );
  }

  return (
    <>
      {requests.length === 0 ? (
        <p className="dim small">{texts.project.noRequests}</p>
      ) : (
        <div className="find">
          <input
            type="search"
            value={view.words}
            placeholder={list.find}
            aria-label={list.find}
            onChange={({ target }) => onViewChange({ ...view, words: target.value })}
          />
          <select
            value={worker}
            aria-label={list.worker}
            onChange={({ target }) => onViewChange({ ...view, worker: target.value })}
          >
            <option value="">{list.everybody}</option>
            {workers.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
      )}
      {results.length > 0 && !isSearching && <Newest project={project.id} files={results} now={now} />}
      {GROUPS.map(renderGroup)}
      {isSearching && groups.size === 0 && <p className="dim small">{list.nothing}</p>}
      {others.length > 0 && !isSearching && (
        <details>
          <summary>{texts.project.talks(others.length)}</summary>
          <Talks chats={others} />
        </details>
      )}
    </>
  );
}

type RowProps = {
  chat: ChatSummary;
  project: Project;
  /** What it has made */
  files: ProjectFile[];
  now: number;
  onTidy: (tidied: boolean) => void;
};

function Row({ chat, project, files, now, onTidy }: RowProps) {
  const { id, title, updatedAt } = chat;
  const request = chat.request!;
  const { state, since, tidied, unopened, pullRequests } = request;
  const people = usePeople();
  const crew = crewOf(request, people);
  const texts = useTexts();
  const { list } = texts.project;
  const language = useLanguage();
  const begun = state === "working" ? since : undefined;
  const age = formatAge(begun ?? updatedAt, now, language);
  const isNew = now - Date.parse(begun ?? updatedAt) < MINUTE_MS;
  const label = (tidied ? list.reopen : list.tidy)(title);
  return (
    <li className={tidied ? "request tidied" : "request"}>
      <a href={chatLink(id)}>
        <StateMark state={state} />
        <span>
          <span className="ago" title={formatMoment(begun ?? updatedAt, language)}>
            {unopened && <i className="dot" role="img" aria-label={list.unopened} />}
            {begun && !isNew ? list.begun(age) : age}
          </span>
          <b>{title}</b>
          <small className={request.problem || refusedMerge(request) ? "alert" : undefined}>
            {describeStep(chat, project, texts)}
          </small>
        </span>
      </a>
      {!since && state !== "queued" && (
        <button type="button" className="tidy" aria-label={label} title={label} onClick={() => onTidy(!tidied)}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={tidied ? "M3.5 6h6a3 3 0 0 1 0 6H6M3.5 6L6 3.5M3.5 6L6 8.5" : "M3 8.5l3.2 3.2L13 5"} />
          </svg>
        </button>
      )}
      <div className="below">
        <Crew crew={crew} />
        <MadeParts project={project.id} files={files} pullRequests={pullRequests} />
      </div>
    </li>
  );
}

type NewestProps = { project: string; files: ProjectFile[]; now: number };

/** The latest results, for those who don't know which request has made them */
function Newest({ project, files, now }: NewestProps) {
  const { list } = useTexts().project;
  const people = usePeople();
  const language = useLanguage();
  const latest = files.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_RESULTS);
  return (
    <section className="newest">
      <h2>
        {list.newest} <a href={projectLink(project, "files")}>{list.allFiles}</a>
      </h2>
      <ul>
        {latest.map(({ file, title, expert, updatedAt }) => (
          <li key={file}>
            <a href={projectLink(project, "files", file)} title={title}>
              <b>{title}</b>
              <small>{expert === undefined ? "" : people(expert).name}</small>
              <small>{formatAge(updatedAt, now, language)}</small>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Talks({ chats }: { chats: ChatSummary[] }) {
  const texts = useTexts().project;
  const language = useLanguage();
  const { name, shape } = usePeople()();
  return (
    <ul>
      {chats.map((chat) => (
        <li key={chat.id}>
          <a className="item with-face" href={chatLink(chat.id)}>
            <Face shape={shape} state={stateOf(chat)} />
            <span>
              <b>{chat.title}</b>
              <small>{texts.writtenBy(name, formatMoment(chat.updatedAt, language))}</small>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
