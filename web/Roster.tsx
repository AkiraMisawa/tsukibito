import { useEffect, useRef } from "react";
import type { ChatSummary, Expert, ExpertRequest } from "../shared/chat.ts";
import type { Texts } from "../shared/locales/index.ts";
import { explain } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { Face, GroupFace } from "./Face.tsx";
import { shortcut } from "./keys.ts";
import { useLanguage, useTexts } from "./language.ts";
import { usePeople } from "./people.ts";
import {
  chatLink,
  expertLink,
  homeLink,
  pageLink,
  projectLink,
  settingsLink,
  type Place,
} from "./place.ts";
import { byUrgency, isOpen, needsUser, stateOf } from "./requests.ts";
import { StateChip } from "./State.tsx";
import { formatSpent, spent } from "./usageTable.ts";
import { useNumberKeys } from "./useNumberKeys.ts";
import type { Overview } from "./useOverview.ts";

type State = ExpertRequest["state"];

type Props = {
  overview: Overview;
  place: Place;
  /** The expert whose page or conversation is open, or null for tsukibito */
  current: string | null;
  /** The project whose page is open. Then nobody else is marked */
  currentProject?: string;
  /** What was used in this month */
  usage: PricedUsage[];
  onNavigate: () => void;
};

/** tsukibito, the projects and the experts, with how they are getting on */
export function Roster({ overview, place, current, currentProject, usage, onNavigate }: Props) {
  const { current: chats, experts } = overview;
  const projects = overview.projects.filter(({ state }) => state !== "archived");
  const archived = overview.projects.length - projects.length;
  const allTexts = useTexts();
  const texts = allTexts.sidebar;
  const language = useLanguage();
  const people = usePeople();
  const { kind } = place;
  const waiting = chats.filter(needsUser).length;
  const own = experts.filter(({ shared }) => !shared);
  const shared = experts.filter(({ shared }) => shared);
  const links = [
    homeLink,
    ...projects.map(({ id }) => projectLink(id)),
    ...[...own, ...shared].map(({ id }) => linkToExpert(chats, id)),
  ];
  const showsNumbers = useNumberKeys(links, onNavigate);
  const roster = useRef<HTMLElement>(null);
  const isElsewhere = ["new-expert", "new-project", "archive", "settings"].includes(kind);
  const atManager = current === null && !currentProject && !isElsewhere;

  useEffect(() => {
    roster.current!.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [current, currentProject, experts.length, projects.length]);

  const linkTo = (href: string) => {
    const number = links.indexOf(href) + 1;
    if (number > 9) return { href };
    const shown = showsNumbers ? number : undefined;
    return { href, "aria-keyshortcuts": shortcut(number), "data-number": shown };
  };

  const projectEntry = (project: Project) => {
    const { id, name, experts, problem } = project;
    const own = chats.filter((chat) => chat.project === id);
    const isPaused = project.state === "paused";
    const news = isPaused ? allTexts.project.news.paused : describeProject(own, allTexts);
    const states = own.map(stateOf);
    const state = (["waiting", "working"] as const).find((each) => states.includes(each));
    return (
      <li key={id}>
        <a
          className="person"
          {...linkTo(projectLink(id))}
          aria-label={name}
          aria-describedby={`news-of-project-${id}`}
          aria-current={currentProject === id ? "page" : undefined}
        >
          <GroupFace shapes={experts.map((expert) => people(expert).shape!)} />
          <span id={`news-of-project-${id}`}>
            <b>{name}</b>
            <span className={problem ? "news alert" : "news"}>
              {problem ? explain(allTexts, problem) : news}
            </span>
          </span>
          {state && <StateChip state={state} />}
        </a>
      </li>
    );
  };

  const entry = ({ id, description, problem }: Expert) => {
    const { name, shape } = people(id);
    const latest = findLatest(chats, id);
    const { state, conclusion } = latest?.request ?? {};
    return (
      <li key={id}>
        <a
          className="person"
          {...linkTo(linkToExpert(chats, id))}
          aria-label={name}
          aria-describedby={`news-of-${id}`}
          aria-current={current === id ? "page" : undefined}
        >
          <Face shape={shape} state={state} />
          <span id={`news-of-${id}`}>
            <b>{name}</b>
            <span className={problem ? "news alert" : "news"}>
              {problem ? explain(allTexts, problem) : (conclusion ?? latest?.title ?? description)}
            </span>
          </span>
          {state && state !== "done" && <StateChip state={state} />}
        </a>
      </li>
    );
  };

  return (
    <nav className="roster" ref={roster} aria-label={texts.label} onClick={onNavigate}>
      <p className="brand">
        <Mark />
        tsukibito
      </p>
      <a
        className="person"
        {...linkTo(homeLink)}
        aria-label={people().name}
        aria-describedby="news-of-manager"
        aria-current={atManager ? "page" : undefined}
      >
        <Face />
        <span id="news-of-manager">
          <b>{people().name}</b>
          <span className="news">
            {waiting > 0 ? texts.waiting(waiting) : texts.nothingWaiting}
          </span>
        </span>
      </a>
      <h2>{texts.projects}</h2>
      <ul>
        {projects.map(projectEntry)}
        <Creation page="new-project" label={texts.newProject} current={kind} />
        {archived > 0 && (
          <li>
            <a
              className="plain"
              href={pageLink("archive")}
              aria-current={kind === "archive" ? "page" : undefined}
            >
              {texts.archive(archived)}
            </a>
          </li>
        )}
      </ul>
      <h2>{texts.experts}</h2>
      <ul>
        {own.map(entry)}
        <Creation page="new-expert" label={texts.newExpert} current={kind} />
        {shared.length > 0 && (
          <li>
            <h2>{texts.sharedExperts}</h2>
          </li>
        )}
        {shared.map(entry)}
      </ul>
      <div className="foot">
        <a href={pageLink("usage")}>
          <span className="dim">{texts.monthUsage}</span>
          <b>{formatSpent(spent(usage), allTexts, language)}</b>
        </a>
        <a href={settingsLink} aria-current={kind === "settings" ? "page" : undefined}>
          <span className="dim">{texts.settings}</span>
        </a>
      </div>
    </nav>
  );
}

type CreationProps = {
  page: "new-project" | "new-expert";
  label: string;
  /** The page that is open */
  current: Place["kind"];
};

function Creation({ page, label, current }: CreationProps) {
  return (
    <li>
      <a
        className="person"
        href={pageLink(page)}
        aria-current={current === page ? "page" : undefined}
      >
        <svg className="add" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
          <circle cx="22" cy="22" r="20" />
          <path d="M22 15v14M15 22h14" />
        </svg>
        <span className="dim">{label}</span>
      </a>
    </li>
  );
}

/** How a project stands, from its conversations */
function describeProject(chats: ChatSummary[], { project: { news } }: Texts): string {
  const requests = chats.flatMap(({ request }) => request ?? []);
  const count = (state: State) => requests.filter((request) => request.state === state).length;
  const fresh = requests.filter(({ unread }) => unread).length;
  if (fresh > 0) return news.fresh(fresh);
  if (requests.length === 0) return news.none;
  return news.busy(count("working"), count("queued")) || news.idle;
}

/**
 * Goes to what is open. Without that it starts a new request, so that none continues an old one by
 * accident. The requests of projects open there, so they don't count.
 */
export function linkToExpert(chats: ChatSummary[], expert: string): string {
  const latest = findLatest(
    chats.filter(({ project }) => !project),
    expert,
  );
  return latest && isOpen(latest) ? chatLink(latest.id) : expertLink(expert);
}

/** The request that matters most: what is open first, then the newest */
function findLatest(chats: ChatSummary[], expert: string): ChatSummary | undefined {
  const own = byUrgency(chats.filter(({ request }) => request?.expert === expert));
  return own.find(isOpen) ?? own[0];
}

/** Two bars, as in the icon of the page */
function Mark() {
  return (
    <svg viewBox="0 0 18 20" width="18" height="20" fill="currentColor" aria-hidden="true">
      <rect width="9" height="20" rx="2" />
      <rect x="12" y="10" width="6" height="10" rx="1.5" opacity="0.55" />
    </svg>
  );
}
