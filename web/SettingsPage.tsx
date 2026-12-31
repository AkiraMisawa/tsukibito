import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Models } from "../shared/chat.ts";
import { templatePrograms, type SettingGroup, type SettingKey } from "../shared/config.ts";
import { diagramUses, type DiagramUse } from "../shared/diagram.ts";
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
import { DiagramSettings } from "./DiagramSettings.tsx";
import { useTexts } from "./language.ts";
import { LOOK_SETTINGS } from "./looks.ts";
import { PageMain } from "./PageMain.tsx";
import { PermissionSettings } from "./PermissionSettings.tsx";
import { DIAGRAMS, PERMISSIONS, SECRETS, VOICE } from "./place.ts";
import { RepositoryState } from "./RepositoryState.tsx";
import { SecretSettings } from "./SecretSettings.tsx";
import { SettingItem } from "./SettingItem.tsx";
import { SettingsNotice } from "./SettingsNotice.tsx";
import { Chip } from "./State.tsx";
import { TemplateState } from "./TemplateSetting.tsx";
import { useAim } from "./useAim.ts";
import { VoiceSettings } from "./VoiceSettings.tsx";

/** The parts of the page. The last one isn't in the settings file. */
type Part = SettingGroup | typeof SECRETS;

type Props = {
  view: SettingsView;
  /** The part to go to */
  setting?: string;
  onChange: (view: SettingsView) => void;
};

/** All settings, made from their definition. Every change is saved at once. */
export function SettingsPage({ view, setting: aim, onChange }: Props) {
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
  const matches = (...parts: string[]) => {
    const text = parts.join("\n").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const found = settings.filter(({ key, group }) => {
    const { title, help } = texts.settings.items[key];
    return matches(key, texts.settings.groups[group], title, help);
  });
  const { permissions, secrets, voice } = texts;
  const groups: Part[] = [...new Set(settings.map(({ group }) => group))];
  const parts = groups.toSpliced(groups.indexOf(PERMISSIONS) + 1, 0, SECRETS).filter((part) => {
    if (found.some(({ group }) => group === part)) return true;
    if (part === SECRETS) return matches(secrets.title, secrets.intro, ...secrets.rules.flat());
    if (part === VOICE) return matches(voice.glossary, voice.glossaryHint);
    if (part !== PERMISSIONS) return false;
    const { title, intro, list, ahead, ask, askHint, judged } = permissions;
    return matches(title, intro, list, ahead, ask, askHint, judged);
  });
  const names = { ...texts.settings.groups, [SECRETS]: secrets.title };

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
    // The path is the key, so that another file is tried anew.
    ...Object.fromEntries(
      templatePrograms.map((program) => {
        const path = values.templates?.[program];
        return [`templates.${program}`, path && <TemplateState key={path} program={program} />];
      }),
    ),
    "claude.enabled": values.claude?.enabled && models && <ClaudeState models={models} />,
  };

  const show = (part: Part) =>
    list.current?.querySelector(`[data-group="${part}"]`)?.scrollIntoView();

  return (
    <PageMain>
      <div className="column wide settings-page">
        <nav aria-label={texts.settings.parts}>
          {parts.map((part) => (
            <button key={part} type="button" className="plain" onClick={() => show(part)}>
              {names[part]}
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
          {parts.length === 0 && <p className="dim">{texts.settings.notFound}</p>}
          {parts.map((part) => {
            if (part === SECRETS) return <SecretSettings key={part} isAim={aim === part} onError={report} />;
            const inPart = found.filter((setting) => setting.group === part);
            const items = (settings: Setting[]) =>
              settings.map((setting) => (
                <SettingItem
                  key={setting.key}
                  setting={setting}
                  value={valueOf(setting, values)}
                  view={view}
                  models={models?.options ?? []}
                  isAim={aim === setting.key}
                  note={notes[setting.key]}
                  onChange={async (value) => onChange(await changeSetting(setting.path, value))}
                />
              ));
            if (part === VOICE) {
              return (
                <VoiceSettings key={part} isAim={aim === part} values={values.voice} onError={report}>
                  {items(inPart)}
                </VoiceSettings>
              );
            }
            if (part === DIAGRAMS) {
              const ofLook = (use: DiagramUse, { key }: Setting) => key.startsWith(`${LOOK_SETTINGS[use]}.`);
              return (
                <DiagramSettings
                  key={part}
                  values={values}
                  uses={diagramUses.filter((use) => inPart.some((setting) => ofLook(use, setting)))}
                  isAim={aim === part || diagramUses.some((use) => aim?.startsWith(LOOK_SETTINGS[use]))}
                  onChange={onChange}
                  onError={report}
                >
                  {items(inPart.filter((setting) => !diagramUses.some((use) => ofLook(use, setting))))}
                </DiagramSettings>
              );
            }
            if (part === PERMISSIONS) {
              const { reading = [], asking = [] } = Object.groupBy(inPart, ({ key }) =>
                key.startsWith("sandbox.") ? "reading" : "asking",
              );
              return (
                <PermissionSettings
                  key={part}
                  servers={Object.keys(values.mcpServers ?? {})}
                  isAim={aim === part}
                  reading={items(reading)}
                  onError={report}
                >
                  {items(asking)}
                </PermissionSettings>
              );
            }
            return (
              <SettingsPart key={part} part={part} title={names[part]} isAim={aim === part}>
                {part === "copilot" && <AccountSettings onChange={loadModels} onError={report} />}
                {items(inPart)}
              </SettingsPart>
            );
          })}
        </div>
      </div>
    </PageMain>
  );
}

function SettingsPart({ part, title, isAim, children }: { part: Part; title: string; isAim: boolean; children: ReactNode }) {
  const section = useAim(isAim, true);
  return (
    <section ref={section} data-group={part}>
      <h2>{title}</h2>
      {children}
    </section>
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
      <Chip state="done">{texts.settings.claudeReady}</Chip>
    </p>
  );
}
