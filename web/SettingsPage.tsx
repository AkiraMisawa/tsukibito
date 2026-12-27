import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Models } from "../shared/chat.ts";
import type { SettingGroup, SettingKey } from "../shared/config.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { listSettings, type Setting, type SettingsView } from "../shared/settings.ts";
import { AccountSettings } from "./AccountSettings.tsx";
import {
  changeSetting,
  fetchModels,
  fetchPersonal,
  fetchSettings,
  fetchSharing,
  toProblem,
  updatePersonal,
  updateSharedExperts,
} from "./api.ts";
import { useTexts } from "./language.ts";
import { RepositoryState } from "./RepositoryState.tsx";
import { SettingItem } from "./SettingItem.tsx";
import { SettingsNotice } from "./SettingsNotice.tsx";

type Props = { view: SettingsView; onChange: (view: SettingsView) => void };

/** All settings, made from their definition. Every change is saved at once. */
export function SettingsPage({ view, onChange }: Props) {
  const texts = useTexts();
  const { schema, values, azureKey, defaultSharedRepository } = view;
  const [models, setModels] = useState<Models | null>(null);
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const { repository } = texts.settings;
  const report = (error: unknown) => setProblem(toProblem(error));
  const loadModels = () => void fetchModels().then(setModels, report);

  // The settings decide which models there are.
  useEffect(loadModels, [values]);

  const settings = useMemo(() => listSettings(schema), [schema]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = settings.filter(({ key, group }) => {
    const { title, help } = texts.settings.items[key];
    const text = [key, texts.settings.groups[group], title, help].join("\n").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const groups = [...new Set(found.map(({ group }) => group))];

  const shared = values.sharing?.repository ?? defaultSharedRepository;
  const notes: Partial<Record<SettingKey, ReactNode>> = {
    "azure.apiKeyEnv": (values.azure || !azureKey.present) && (
      <p className={azureKey.present ? "dim" : "alert"}>
        {azureKey.present
          ? texts.settings.azureKeySet(azureKey.variable)
          : texts.settings.azureKeyMissing(azureKey.variable)}
      </p>
    ),
    "sharing.repository": shared && (
      <RepositoryState
        key={shared}
        load={fetchSharing}
        update={updateSharedExperts}
        describe={({ experts }, time) => repository.sharedAsOf(repository.experts(experts), time)}
        onError={report}
      />
    ),
    personalRepository: values.personalRepository && (
      <RepositoryState
        key={values.personalRepository}
        load={fetchPersonal}
        update={updatePersonal}
        describe={(_, time) => repository.savedAsOf(time)}
        more={({ unmerged, replaced }) => (
          <>
            {unmerged && (
              <p>
                {repository.unmerged}{" "}
                <a href={unmerged.url} target="_blank" rel="noreferrer">
                  {unmerged.opened ? repository.showPullRequest : repository.showUnmerged}
                </a>
              </p>
            )}
            {unmerged?.reason && <p className="dim">{repository.notOpened(unmerged.reason)}</p>}
            {replaced && <p className="dim">{repository.replaced(replaced)}</p>}
          </>
        )}
        // It may have brought other settings.
        onUpdated={() => void fetchSettings().then(onChange, report)}
        onError={report}
      />
    ),
    "claude.enabled": values.claude?.enabled && models && <ClaudeState models={models} />,
  };

  const show = (group: SettingGroup) =>
    list.current?.querySelector(`[data-group="${group}"]`)?.scrollIntoView();

  return (
    <main>
      <div className="column wide settings-page">
        <nav aria-label={texts.settings.parts}>
          {groups.map((group) => (
            <button key={group} type="button" className="plain" onClick={() => show(group)}>
              {texts.settings.groups[group]}
            </button>
          ))}
        </nav>
        <div ref={list}>
          <input
            type="search"
            placeholder={texts.settings.search}
            aria-label={texts.settings.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <SettingsNotice view={view} />
          {problem && (
            <p className="notice error" role="alert">
              {explain(texts, problem)}
            </p>
          )}
          {groups.length === 0 && <p className="dim">{texts.settings.notFound}</p>}
          {groups.map((group) => (
            <section key={group} data-group={group}>
              <h2>{texts.settings.groups[group]}</h2>
              {group === "copilot" && <AccountSettings onChange={loadModels} onError={report} />}
              {found
                .filter((setting) => setting.group === group)
                .map((setting) => (
                  <SettingItem
                    key={setting.key}
                    setting={setting}
                    value={valueOf(setting, values)}
                    view={view}
                    models={models?.options ?? []}
                    note={notes[setting.key]}
                    onChange={async (value) => onChange(await changeSetting(setting.path, value))}
                  />
                ))}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

/** What the file says about a setting, or undefined */
function valueOf({ path }: Setting, values: object): unknown {
  return path.reduce<unknown>((value, name) => (value as Record<string, unknown>)?.[name], values);
}

/** Whether Claude can be used, or what is missing */
function ClaudeState({ models: { options, problems } }: { models: Models }) {
  const texts = useTexts();
  const problem = problems.find(({ code }) => code.startsWith("claude-"));
  if (problem) return <p className="notice">{explain(texts, problem)}</p>;
  if (!options.some(({ provider }) => provider === "claude")) return null;
  return (
    <p>
      <span className="chip done">{texts.settings.claudeReady}</span>
    </p>
  );
}
