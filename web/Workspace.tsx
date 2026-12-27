import { useEffect, useMemo, useState, type MouseEvent } from "react";
import type { Models } from "../shared/chat.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { SettingsView } from "../shared/settings.ts";
import type { PricedUsage } from "../shared/usage.ts";
import { changeSetting, fetchModels, fetchUsage, toProblem } from "./api.ts";
import { thisMonth } from "./dates.ts";
import { ExpertSettings } from "./ExpertSettings.tsx";
import { KnowledgePage } from "./KnowledgePage.tsx";
import { useTexts } from "./language.ts";
import { meet, PeopleContext } from "./people.ts";
import {
  expertLink,
  homeLink,
  pageLink,
  settingsFileLink,
  settingsLink,
  usePlace,
  type ExpertTab,
} from "./place.ts";
import { RequestsPage } from "./RequestsPage.tsx";
import { needsUser, stateOf } from "./requests.ts";
import { linkToExpert, Roster } from "./Roster.tsx";
import { SettingsFile } from "./SettingsFile.tsx";
import { SettingsPage } from "./SettingsPage.tsx";
import { StageHeader } from "./StageHeader.tsx";
import { Tabs, type Tab } from "./Tabs.tsx";
import { Talk } from "./Talk.tsx";
import { TriggersPage } from "./Triggers.tsx";
import { UsagePage } from "./UsagePage.tsx";
import { useNotifications } from "./useNotifications.ts";
import { emptyOverview, useOverview } from "./useOverview.ts";

type Props = {
  /** null if they can't be read */
  settings: SettingsView | null;
  onSettingsChange: (settings: SettingsView) => void;
};

const MANAGER_PAGES = ["requests", "triggers", "usage"] as const;
const EXPERT_PAGES = ["requests", "triggers", "knowledge", "settings"] as const;

export function Workspace({ settings, onSettingsChange }: Props) {
  const texts = useTexts();
  const place = usePlace();
  const [models, setModels] = useState<Models | null>(null);
  /** What was used in this month */
  const [usage, setUsage] = useState<PricedUsage[]>([]);
  /** Whether the roster is open on a narrow screen. On a wide one it always shows */
  const [rosterOpen, setRosterOpen] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** The conversation that was started last. The overview lists it only a moment later */
  const [started, setStarted] = useState<{ id: string; expert: string | null }>();

  const report = (error: unknown) => setProblem(toProblem(error));
  const { overview = emptyOverview, reload } = useOverview(report);
  const { chats, experts } = overview;
  const people = useMemo(() => meet(experts, texts.manager), [experts, texts]);

  const inSettings = place.kind === "settings";
  const chatId = place.kind === "chat" ? place.id : null;
  useNotifications(overview === emptyOverview ? undefined : chats, chatId);
  const chat = chats.find(({ id }) => id === chatId);
  const partner = started?.id === chatId ? started.expert : chat?.request?.expert;
  const expertId = (place.kind === "expert" ? place.id : partner) ?? null;
  const expert = experts.find(({ id }) => id === expertId);
  const tab: ExpertTab = place.kind === "expert" ? place.tab : "talk";

  // The settings can change which models there are.
  useEffect(() => {
    if (!inSettings) fetchModels().then(setModels, report);
  }, [inSettings]);

  useEffect(() => setProblem(null), [location.hash]);

  // Usage changes only together with a conversation. Without it the rest still works.
  useEffect(() => {
    fetchUsage(thisMonth()).then(({ records }) => setUsage(records), () => {});
  }, [chats]);

  function tabs(): Tab[] {
    if (!expertId) {
      const page = MANAGER_PAGES.find((page) => page === place.kind);
      return [
        { label: texts.tabs.talk, link: chatId ? location.hash : homeLink, current: !page },
        ...MANAGER_PAGES.map((each) => ({
          label: texts.tabs[each === "requests" ? "allRequests" : each],
          link: pageLink(each),
          current: each === page,
        })),
      ];
    }
    const talk = chatId ? location.hash : linkToExpert(chats, expertId);
    return [
      { label: texts.tabs.talk, link: tab === "talk" ? location.hash : talk, current: tab === "talk" },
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

  function renderPage() {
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
    if (place.kind === "requests") return <RequestsPage chats={chats} onError={report} />;
    if (place.kind === "triggers") return <TriggersPage {...automaticWork} />;
    if (place.kind === "usage") {
      return <UsagePage chats={chats} experts={experts} onError={report} />;
    }
    if (place.kind === "expert" && expert) {
      if (tab === "requests") {
        return <RequestsPage key={expert.id} chats={chats} expert={expert.id} onError={report} />;
      }
      if (tab === "triggers") return <TriggersPage {...automaticWork} expert={expert} />;
      if (tab === "knowledge" && !expert.problem) {
        return <KnowledgePage key={expert.id} expert={expert} file={place.file} onError={report} />;
      }
      if (tab !== "talk") {
        return (
          <ExpertSettings
            expert={expert}
            models={models?.options ?? []}
            isSaved={Boolean(settings?.values.personalRepository) && !expert.shared}
            key={expert.id}
            onChange={async (path, value) => {
              onSettingsChange(await changeSetting(["experts", expert.id, ...path], value));
              await reload();
            }}
          />
        );
      }
    }
    const drafts: Partial<Record<typeof place.kind, string>> = {
      "new-expert": texts.expert.newExpertDraft,
      "new-trigger": texts.triggers.draft,
    };
    return (
      <Talk
        key={location.hash}
        chatId={chatId}
        expertId={expertId}
        draft={drafts[place.kind]}
        overview={overview}
        models={models}
        settings={settings?.values}
        problem={problem}
        onProblem={setProblem}
        onStart={(id) => setStarted({ id, expert: expertId })}
        onChange={reload}
      />
    );
  }

  const waiting = chats.filter(needsUser).length;
  const news = waiting > 0 ? texts.sidebar.waiting(waiting) : texts.sidebar.nothingWaiting;
  const talks = place.kind === "chat" || (place.kind === "expert" && tab === "talk");
  const showsProblem = !talks && !["home", "new-expert", "new-trigger"].includes(place.kind);

  /** The roster lies over the page, so a click beside it only closes it. */
  function closeRoster(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    setRosterOpen(false);
  }

  return (
    <PeopleContext value={people}>
      <div
        className={rosterOpen ? "app roster-open" : "app"}
        onKeyDown={({ key }) => key === "Escape" && setRosterOpen(false)}
      >
        <Roster
          overview={overview}
          place={place}
          current={expertId}
          usage={usage}
          onNavigate={() => setRosterOpen(false)}
        />
        <div className="stage" onClickCapture={rosterOpen ? closeRoster : undefined}>
          <header>
            <button
              type="button"
              className="plain roster-toggle"
              aria-expanded={rosterOpen}
              onClick={() => setRosterOpen(!rosterOpen)}
            >
              {texts.sidebar.toggle}
            </button>
            {inSettings ? (
              <>
                <h1>{texts.sidebar.settings}</h1>
                <Tabs label={texts.settings.views.label} tabs={settingsTabs()} />
              </>
            ) : (
              <StageHeader
                person={people(expertId)}
                detail={expertId ? (expert?.description ?? "") : news}
                problem={expert?.problem}
                state={chat && stateOf(chat)}
                tabs={tabs()}
              />
            )}
          </header>
          {renderPage()}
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
