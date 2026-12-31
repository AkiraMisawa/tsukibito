import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { Models } from "../shared/chat.ts";
import { needsUser, stateOf } from "../shared/chatState.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Project } from "../shared/projects.ts";
import type { SettingsView } from "../shared/settings.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { changeSetting, fetchModels, fetchUsage, setTaskMode, toProblem } from "./api.ts";
import { ArchivePage } from "./ArchivePage.tsx";
import { PageContext, type Frame } from "./beside.ts";
import { ProjectBeside, TalkBeside } from "./BesideParts.tsx";
import { thisMonth } from "./dates.ts";
import { Edge } from "./Edge.tsx";
import { ExpertNote } from "./ExpertNote.tsx";
import { ExpertSettings } from "./ExpertSettings.tsx";
import { KnowledgePage } from "./KnowledgePage.tsx";
import { useTexts } from "./language.ts";
import { NewProject } from "./NewProject.tsx";
import { meet, PeopleContext, REVIEWER } from "./people.ts";
import { DayPage, PlanPane } from "./PlanPane.tsx";
import { ProjectHeader } from "./ProjectHeader.tsx";
import { ProjectPage } from "./ProjectPage.tsx";
import { ProjectSettings } from "./ProjectSettings.tsx";
import { describeManager } from "./news.ts";
import {
  expertLink,
  homeLink,
  pageLink,
  settingsFileLink,
  settingsLink,
  resultsLink,
  tasksLink,
  usePlace,
  weekLink,
  type ExpertTab,
  type Place,
} from "./place.ts";
import { StatesContext, statesOf } from "./PullRequestIcon.tsx";
import { RequestsPage } from "./RequestsPage.tsx";
import { ReviewPage } from "./ReviewPage.tsx";
import { ResultBeside, ResultsPage } from "./ResultsPage.tsx";
import { ReviewsPage } from "./ReviewsPage.tsx";
import { linkToExpert, Roster } from "./Roster.tsx";
import { SettingsFile } from "./SettingsFile.tsx";
import { SettingsPage } from "./SettingsPage.tsx";
import { StageHeader } from "./StageHeader.tsx";
import { StandardsPage } from "./StandardsPage.tsx";
import { Tabs, type Tab } from "./Tabs.tsx";
import { Talk } from "./Talk.tsx";
import { TasksPage } from "./TasksPage.tsx";
import { TriggersPage } from "./Triggers.tsx";
import { UsagePage } from "./UsagePage.tsx";
import { useBoard } from "./useBoard.ts";
import { useNotifications } from "./useNotifications.ts";
import { useOpenChats } from "./useOpenChats.ts";
import { emptyOverview, useOverview } from "./useOverview.ts";
import { useBriefNotification } from "./useBriefNotification.ts";
import { usePane, type Pane } from "./usePane.ts";
import { useShortcutHint } from "./shortcuts.ts";
import { useRoster } from "./useRoster.ts";
import { useWayBack } from "./useWayBack.ts";
import { WeekPage } from "./WeekPage.tsx";

type Props = {
  /** null if they can't be read */
  settings: SettingsView | null;
  onSettingsChange: (settings: SettingsView) => void;
};

const MANAGER_PAGES = ["tasks", "requests", "results", "week", "reviews", "triggers", "usage"] as const;
const EXPERT_PAGES = ["requests", "triggers", "knowledge", "settings"] as const;

export function Workspace({ settings, onSettingsChange }: Props) {
  const texts = useTexts();
  const { place, address } = usePlace();
  const [models, setModels] = useState<Models | null>(null);
  /** What was used in this month */
  const [usage, setUsage] = useState<PricedUsage[]>([]);
  const roster = useRoster();
  const listHint = useShortcutHint("list", useTexts().sidebar.toggle);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The conversation that was started last. The overview lists it only a moment later */
  const [started, setStarted] = useState<{ id: string; expert: string | null; project?: string; ongoing?: boolean }>();
  /** After a pause, the ongoing conversation goes on in another one, and everything on the screen stays */
  const [goneOn, setGoneOn] = useState<{ id: string; key: string }>();

  const report = (error: unknown) => setProblem(toProblem(error));
  /** A number from the settings, or what counts without it */
  const settingOf = (key: "parallelRequests" | "reviewTokensPerDay") =>
    settings?.values[key] ?? (settings?.schema.properties?.[key]?.default as number | undefined);
  const { overview = emptyOverview, reload } = useOverview(report);
  const { chats, experts, projects } = overview;
  const { board, reloadCalendars } = useBoard(overview.tasks, chats);
  const states = useMemo(() => statesOf(chats), [chats]);
  const people = useMemo(() => meet(experts, texts.manager, texts.review.agent), [experts, texts]);

  const inSettings = place.kind === "settings";
  const current = chats.find(({ part }) => part?.isCurrent)?.id ?? null;
  const isHome = place.kind === "home";
  const chatId = place.kind === "chat" ? place.id : isHome ? (started?.ongoing ? started.id : current) : null;
  const chat = chats.find(({ id }) => id === chatId);
  const begun = started?.id === chatId ? started : undefined;
  const projectId = place.kind === "project" ? place.id : (begun?.project ?? chat?.project);
  const project = projects.find(({ id }) => id === projectId);
  const open = useOpenChats(place, project, chats, started?.id);
  const inProjectSettings = place.kind === "project" && place.view === "settings";
  const isLoaded = overview !== emptyOverview;
  const hasPlan = isHome && !!board && (board.open.length > 0 || board.situation.meetings.some(({ day }) => day >= board.today));
  const pane = usePane(
    address,
    isLoaded ? namesInPane(place) || open.request !== null : undefined,
    !!chat?.request?.review || (!!project && !inProjectSettings) || hasPlan,
  );
  const back = useWayBack(inSettings, chat?.part ? undefined : (chat?.title ?? project?.name));
  /** The request that is on the screen beside a conversation */
  const besideId = pane?.isOpen ? open.request : null;
  useBriefNotification(board, overview, !!current || (isHome && document.hasFocus()));
  useNotifications(isLoaded ? chats : undefined, projects, [open.talk ?? chatId, besideId]);
  const partner = begun ? begun.expert : chat?.request?.expert;
  const expertId = (place.kind === "expert" ? place.id : partner) ?? null;
  const expert = experts.find(({ id }) => id === expertId);
  const isReview = place.kind === "reviews" || place.kind === "standards" || !!chat?.request?.review;
  const tab: ExpertTab = place.kind === "expert" ? place.tab : "talk";

  // The settings can change which models there are.
  useEffect(() => {
    if (!inSettings) fetchModels().then(setModels, report);
  }, [inSettings]);

  useEffect(() => setProblem(null), [address]);

  // From then on, the list tells which part of the ongoing conversation is the current one.
  useEffect(() => {
    if (started?.ongoing && chats.some(({ id }) => id === started.id)) setStarted(undefined);
  }, [chats, started]);

  // Usage changes only together with a conversation. Without it the rest still works.
  useEffect(() => {
    fetchUsage(thisMonth()).then(({ records }) => setUsage(records), () => {});
  }, [chats]);

  function tabs(): Tab[] {
    if (!expertId) {
      const page = isReview ? "reviews" : MANAGER_PAGES.find((page) => page === (place.kind === "day" ? "tasks" : place.kind));
      const talk = (chatId && !isReview && address) || homeLink;
      return [
        { label: texts.tabs.talk, link: talk, current: !page },
        ...MANAGER_PAGES.map((each) => ({
          label: texts.tabs[each === "requests" ? "allRequests" : each],
          link: each === "tasks" ? tasksLink() : each === "week" ? weekLink() : each === "results" ? resultsLink : pageLink(each),
          current: each === page,
        })),
      ];
    }
    const talk = chatId ? address : linkToExpert(chats, expertId);
    return [
      { label: texts.tabs.talk, link: tab === "talk" ? address : talk, current: tab === "talk" },
      ...EXPERT_PAGES.map((each) => ({
        label: texts.tabs[each],
        link: expertLink(expertId, each),
        current: each === tab,
      })),
    ];
  }

  function settingsTabs(): Tab[] {
    const json = place.kind === "settings" && place.json;
    return [
      { label: texts.settings.views.page, link: settingsLink, current: !json },
      { label: texts.settings.views.json, link: settingsFileLink(), current: json },
    ];
  }

  function renderHeader() {
    if (inSettings) {
      return (
        <>
          {back && (
            <a
              className="back"
              href={back.link || homeLink}
              aria-label={back.title && texts.settings.backTo(back.title)}
              title={`${back.title ? texts.settings.backTo(back.title) : texts.settings.back} (Esc)`}
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M10 3L5 8l5 5" />
              </svg>
              <span>{back.title ?? texts.settings.back}</span>
            </a>
          )}
          <h1>{texts.sidebar.settings}</h1>
          <Tabs label={texts.settings.views.label} tabs={settingsTabs()} />
        </>
      );
    }
    if (project) {
      return (
        <ProjectHeader project={project} inSettings={inProjectSettings} />
      );
    }
    if (place.kind === "new-project") {
      return (
        <div className="who">
          <h1>{texts.sidebar.newProject}</h1>
          <p className="dim">{texts.project.newDetail}</p>
        </div>
      );
    }
    if (place.kind === "archive") {
      return (
        <div className="who">
          <h1>{texts.project.archiveTitle}</h1>
          <p className="dim">{texts.project.archiveDetail}</p>
        </div>
      );
    }
    return (
      <StageHeader
        person={people(isReview ? REVIEWER : expertId)}
        detail={isReview ? texts.review.detail : expertId ? (expert?.description ?? "") : news}
        problem={expert?.problem}
        state={chat && stateOf(chat)}
        tabs={tabs()}
      />
    );
  }

  /**
   * Draws the pages that are no conversation and belong to no project. undefined for all others. Beside a
   * conversation there is only room for what they are about.
   */
  function renderPlain(place: Place, isBeside = false): ReactNode {
    const automaticWork = {
      overview,
      models: models?.options ?? [],
      usage,
      onChange: reload,
      onError: report,
    };
    if (place.kind === "settings") {
      if (!settings) return null;
      const View = place.json ? SettingsFile : SettingsPage;
      return <View view={settings} setting={place.setting} onChange={onSettingsChange} />;
    }
    if (place.kind === "requests") {
      return <RequestsPage chats={chats} projects={projects} onError={report} />;
    }
    if (place.kind === "results") return <ResultsPage key={place.file ?? ""} file={place.file} overview={overview} />;
    if (place.kind === "reviews") {
      return (
        <ReviewsPage
          chats={chats}
          models={models}
          settings={settings?.values}
          tokensPerDay={settingOf("reviewTokensPerDay")}
          onChange={reload}
        />
      );
    }
    if (place.kind === "standards") return <StandardsPage />;
    if (place.kind === "tasks") {
      return (
        board && (
          <TasksPage
            board={board}
            view={place.view}
            current={place.task}
            paneOpen={!isBeside && !!pane?.isOpen}
            isAlone={isBeside && !!place.task}
            experts={experts}
            projects={projects}
            onChange={reload}
            onCalendarsChange={reloadCalendars}
          />
        )
      );
    }
    if (place.kind === "archive") {
      return <ArchivePage projects={projects} onChange={reload} onError={report} />;
    }
    if (place.kind === "triggers") return <TriggersPage {...automaticWork} />;
    if (place.kind === "day") return board && <DayPage day={place.day} board={board} />;
    if (place.kind === "week") return <WeekPage day={place.day} overview={overview} onError={report} />;
    if (place.kind === "usage") {
      return <UsagePage chats={chats} experts={experts} projects={projects} onError={report} />;
    }
    const expert = place.kind === "expert" && experts.find(({ id }) => id === place.id);
    if (expert) {
      const { tab, file } = place;
      if (tab === "requests") {
        return (
          <RequestsPage
            key={expert.id}
            chats={chats}
            projects={projects}
            expert={expert.id}
            onError={report}
          />
        );
      }
      if (tab === "triggers") return <TriggersPage {...automaticWork} expert={expert} />;
      if (tab === "knowledge" && !expert.problem && file && isBeside) {
        return (
          <div className="scroll">
            <ExpertNote
              key={file}
              note={{ expert: expert.id, file }}
              chats={chats}
              linkTo={(other) => expertLink(expert.id, "knowledge", other)}
              onError={report}
            />
          </div>
        );
      }
      if (tab === "knowledge" && !expert.problem) {
        return (
          <KnowledgePage
            key={expert.id}
            expert={expert}
            file={file}
            paneOpen={!!pane?.isOpen}
            onError={report}
          />
        );
      }
      if (tab !== "talk") {
        return (
          <ExpertSettings
            expert={expert}
            models={models?.options ?? []}
            taskMode={overview.tasks?.modes[expert.id] ?? "ask"}
            isSaved={Boolean(settings?.values.personalRepository) && !expert.shared}
            key={expert.id}
            onChange={async (path, value) => {
              onSettingsChange(await changeSetting(["experts", expert.id, ...path], value));
              await reload();
            }}
            onTaskModeChange={(mode) => setTaskMode(expert.id, mode).then(reload)}
          />
        );
      }
    }
    return undefined;
  }

  function renderPage() {
    const plain = renderPlain(place);
    if (plain !== undefined) return plain;
    // Only the chats tell whether this one stands beside another, as in a project. It would jump there.
    if (place.kind === "chat" && !isLoaded && !problem) return null;
    if (chat?.request?.review) {
      return (
        <ReviewPage
          key={chat.id}
          chat={chat}
          talking={!!pane?.isOpen}
          overview={overview}
          models={models}
          settings={settings?.values}
          onStart={() => {}}
          onChange={reload}
        />
      );
    }
    if (place.kind === "new-project") {
      const from = chats.find(({ id }) => id === place.from);
      // The conversation gives the project its first name.
      return <NewProject key={from?.id} from={from} experts={experts} onChange={reload} />;
    }
    if (project) return renderProject(project);
    // It is still loading, or the project is gone.
    if (place.kind === "project") {
      return (
        <main className="sheet">
          {isLoaded && <p>{texts.problems["project-not-found"]()}</p>}
        </main>
      );
    }
    const drafts: Partial<Record<typeof place.kind, string>> = {
      "new-expert": texts.expert.newExpertDraft,
      "new-trigger": texts.triggers.draft,
    };
    const isOngoing = !expertId && (!chatId || !!begun?.ongoing || !!chat?.part);
    const key = goneOn && goneOn.id === chatId ? goneOn.key : isHome ? chatId : address;
    const talk = (
      <Talk
        key={key}
        chatId={chatId}
        expertId={expertId}
        draft={drafts[place.kind]}
        overview={overview}
        models={models}
        settings={settings?.values}
        board={board}
        problem={problem}
        onProblem={setProblem}
        hasPane={pane !== null}
        isOngoing={isOngoing}
        isTopic={place.kind !== "home"}
        onStart={(id) => {
          setStarted({ id, expert: expertId, ongoing: isOngoing });
          if (chatId && key) setGoneOn({ id, key });
        }}
        onChange={reload}
      />
    );
    if (!isHome) return talk;
    return (
      <div className="with-panel">
        <div className="half">{talk}</div>
        {hasPlan && pane?.isOpen && <PlanPane board={board} />}
      </div>
    );
  }

  function renderProjectSettings(project: Project, part: string | undefined) {
    return (
      <ProjectSettings
        key={project.id}
        project={project}
        part={part}
        experts={experts}
        models={models?.options ?? []}
        usualEffort={settings?.values?.defaultEffort ?? null}
        chats={chats.filter((chat) => chat.project === project.id)}
        usage={usage.filter((record) => record.project === project.id)}
        onChange={reload}
      />
    );
  }

  /** Draws a page beside a conversation. */
  function renderBeside(place: Place, frame: Frame): ReactNode {
    const chat = place.kind === "chat" && chats.find(({ id }) => id === place.id);
    const project = projects.find(({ id }) => id === (place.kind === "project" ? place.id : chat && chat.project));
    const common = { board, overview, models, settings: settings?.values, onChange: reload, frame };
    if (place.kind === "project" && project) {
      if (place.view === "settings") return frame(undefined, renderProjectSettings(project, place.file));
      return <ProjectBeside key={project.id} project={project} view={place.view} file={place.file} {...common} />;
    }
    if (place.kind === "results" && place.file) {
      return <ResultBeside key={place.file} file={place.file} overview={overview} frame={frame} />;
    }
    if (chat) return <TalkBeside key={chat.id} chat={chat} project={project} {...common} />;
    const gone = isLoaded && (
      <div className="scroll">
        <p>{texts.shown.gone}</p>
      </div>
    );
    return frame(undefined, renderPlain(place, true) ?? gone);
  }

  function renderProject(project: Project) {
    if (place.kind === "project" && inProjectSettings) return renderProjectSettings(project, place.file);
    return (
      <ProjectPage
        key={project.id}
        project={project}
        view={place.kind === "project" ? place.view : "talk"}
        file={place.kind === "project" ? place.file : undefined}
        open={open}
        paneOpen={!!pane?.isOpen}
        onTalk={() => pane?.uncover()}
        limit={settingOf("parallelRequests")}
        usage={usage.filter((record) => record.project === project.id)}
        board={board}
        overview={overview}
        models={models}
        settings={settings?.values}
        problem={problem}
        onProblem={setProblem}
        onStart={(id) => setStarted({ id, expert: null, project: project.id })}
        onChange={reload}
      />
    );
  }

  const news = describeManager(overview, texts);
  const talks = place.kind === "chat" || (place.kind === "expert" && tab === "talk");
  const showsProblem =
    !talks && !["home", "new-expert", "new-trigger", "new-topic", "project", "reviews", "standards"].includes(place.kind);

  /** While the roster lies over the page, a click beside it only closes it. */
  function uncover(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    roster.uncover();
  }

  return (
    <PeopleContext value={people}>
      <div
        className={roster.isOpen ? "app" : "app without-roster"}
        onKeyDown={({ key }) => key === "Escape" && roster.uncover()}
      >
        <Roster
          overview={overview}
          place={place}
          current={project ? null : expertId}
          currentProject={project?.id}
          usage={usage}
          onNavigate={roster.uncover}
        />
        {roster.isOpen && <Edge of="roster" />}
        <div className="stage" onClickCapture={roster.covers ? uncover : undefined}>
          <header>
            <button
              type="button"
              className="plain roster-toggle"
              aria-label={texts.sidebar.toggle}
              aria-expanded={roster.isOpen}
              {...listHint}
              onClick={roster.toggle}
            >
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
                <rect x="2" y="3.5" width="16" height="13" rx="3" />
                <path d="M7.5 3.5v13" />
              </svg>
            </button>
            {renderHeader()}
            {pane && (
              <PaneButton
                pane={pane}
                waiting={isHome ? 0 : overview.current.filter((chat) => chat.project === projectId && needsUser(chat)).length}
              />
            )}
          </header>
          <StatesContext value={states}>
            <PageContext value={renderBeside}>{renderPage()}</PageContext>
          </StatesContext>
          {showsProblem && problem && (
            <footer>
              <p className="notice error" role="alert">
                {explain(texts, problem)}
              </p>
            </footer>
          )}
        </div>
      </div>
    </PeopleContext>
  );
}

/** Whether the address names what a pane beside the page shows. Only the chats tell which of them are requests */
function namesInPane(place: Place): boolean {
  if (place.kind === "project") return !["talk", "new", "settings"].includes(place.view);
  if (place.kind === "expert") return place.tab === "knowledge" && !!place.file;
  return place.kind === "tasks" && !!place.task;
}

type PaneButtonProps = {
  pane: Pane;
  /** How many requests in it need the user */
  waiting: number;
};

function PaneButton({ pane: { isOpen, toggle }, waiting }: PaneButtonProps) {
  const texts = useTexts().sidebar;
  return (
    <button
      type="button"
      className="plain pane-toggle"
      aria-label={texts.togglePane}
      aria-description={waiting > 0 ? texts.waiting(waiting) : undefined}
      aria-expanded={isOpen}
      {...useShortcutHint("pane", texts.togglePane)}
      onClick={toggle}
    >
      {!isOpen && waiting > 0 && <b className="badge">{waiting}</b>}
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <rect x="2" y="3.5" width="16" height="13" rx="3" />
        <path d="M12.5 3.5v13" />
      </svg>
    </button>
  );
}
