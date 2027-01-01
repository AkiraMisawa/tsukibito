import { useId, useState, type ReactNode } from "react";
import { briefParts } from "../shared/brief.ts";
import type { ModelOption } from "../shared/chat.ts";
import type { ConfigFile } from "../shared/config.ts";
import { efforts, type Effort } from "../shared/effort.ts";
import { locales, type Language } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Setting, SettingsView } from "../shared/settings.ts";
import type { ShortcutName } from "../shared/shortcuts.ts";
import { toProblem } from "./api.ts";
import { FONT_SIZES, FontControl } from "./AppearanceControls.tsx";
import { offeredEfforts } from "./EffortPicker.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { settingsFileLink } from "./place.ts";
import { ShortcutControl } from "./ShortcutControl.tsx";
import { TemplateField } from "./TemplateSetting.tsx";
import { asText, TextControl, type Format, type TextProps } from "./TextControl.tsx";
import { useAim } from "./useAim.ts";
import { Weekdays } from "./Weekdays.tsx";

type Props = {
  setting: Setting;
  /** What the file says, or undefined if the default is in use */
  value: unknown;
  view: SettingsView;
  models: ModelOption[];
  /** Whether the user has come for it */
  isAim: boolean;
  /** Shown below, such as whether it works */
  note?: ReactNode;
  /** Without a value, the setting gets its default again. */
  onChange: (value: unknown) => Promise<void>;
};

/** A setting with its explanation. It is marked if it was changed, and can be reset then. */
export function SettingItem({ setting, value, view, models, isAim, note, onChange }: Props) {
  const texts = useTexts();
  const { key, schema } = setting;
  const { title, help } = texts.settings.items[key];
  const id = useId();
  const section = useAim(isAim, true);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const changed = value !== undefined;

  async function change(next: unknown) {
    setProblem(null);
    setSaved(false);
    try {
      await onChange(next);
      setSaved(true);
    } catch (error) {
      setProblem(toProblem(error));
    }
  }

  function renderControl() {
    const text = (format: Format, more: Partial<TextProps> = {}) => (
      <TextControl
        label={title}
        value={value}
        format={format}
        placeholder={String(schema.default || texts.settings.notSet)}
        onChange={change}
        {...more}
      />
    );
    switch (key) {
      case "language":
      case "voice.language":
        return choice(
          schema.enum!,
          key === "language" ? texts.settings.languageAuto : texts.settings.spokenLanguageAuto,
          (language) => locales[language as Language].languageName,
        );
      case "defaultModel":
      case "permissions.model":
        return (
          <ModelPicker
            label={title}
            options={models}
            value={(value as string) ?? ""}
            noneLabel={key === "defaultModel" ? texts.settings.defaultModelAuto : texts.settings.judgeModelAuto}
            onChange={(id) => void change(id || undefined)}
          />
        );
      case "defaultEffort": {
        const offered = offeredEfforts(models, null);
        const levels = efforts.filter((effort) => effort === value || offered.includes(effort));
        return choice(levels, texts.effort.standard, (level) => texts.effort.levels[level as Effort]);
      }
      case "permissions.mode":
        return explainedChoice(texts.permissions.modes);
      case "sandbox.homeFolder":
        return explainedChoice(texts.permissions.homeFolder);
      case "sandbox.open":
        return text(asLines, { multiline: true, placeholder: "~/data" });
      case "sandbox.closed":
        return text(asLines, { multiline: true, placeholder: "~/private" });
      case "voice.transcribe":
        return explainedChoice(texts.voice.places, "ask");
      case "voice.modelSource":
        return text(asText, { placeholder: view.defaultModelSource });
      case "instructions":
      case "diagramWishes":
        return text(asText, { multiline: true });
      case "appearance.fontSize":
        return choice(FONT_SIZES, undefined, (size) => `${size} px`);
      case "appearance.fontFamily":
      case "appearance.codeFontFamily":
        return (
          <FontControl
            label={title}
            value={value as string | undefined}
            isForCode={key === "appearance.codeFontFamily"}
            onChange={change}
          />
        );
      case "shortcuts.list":
      case "shortcuts.pane":
      case "shortcuts.changes":
        return <ShortcutControl name={key.replace("shortcuts.", "") as ShortcutName} label={title} onChange={change} />;
      case "azure.models":
        return (
          <>
            {text(asModels((value ?? []) as AzureModel[]), { multiline: true })}
            <small>{texts.settings.azureModelsHint}</small>
          </>
        );
      case "expertsDirectory":
        return text(asText, { placeholder: view.defaultExpertsDirectory });
      case "sharing.repository":
        return text(asText, {
          placeholder: view.defaultSharedRepository ?? "https://github.com/my-company/experts",
        });
      case "templates.powerpoint":
      case "templates.word": {
        const isWord = key === "templates.word";
        return (
          <TemplateField program={isWord ? "word" : "powerpoint"} label={title} onChoose={(path) => void change(path)}>
            {text(asText, { placeholder: `~/templates/company.${isWord ? "dotx" : "potx"}` })}
          </TemplateField>
        );
      }
      case "personalRepository":
        return text(asText, { placeholder: "https://github.com/my-name/tsukibito-settings" });
      case "workday.start":
      case "workday.end":
      case "workday.breakStart":
      case "workday.breakEnd":
      case "brief.time":
        // It has no placeholder, so it shows the default as its value.
        return text(asText, { type: "time", value: value ?? schema.default });
      case "workday.days":
        return (
          <div className="days" role="group" aria-label={title}>
            <Weekdays
              chosen={(value ?? schema.default) as number[]}
              onChange={(days) => void change(days)}
            />
          </div>
        );
      case "brief.parts":
        return (
          <div className="days" role="group" aria-label={title}>
            {briefParts.map((part) => (
              <label key={part}>
                <input
                  type="checkbox"
                  checked={((value ?? schema.default) as string[]).includes(part)}
                  onChange={({ target }) => {
                    const others = ((value ?? schema.default) as string[]).filter((other) => other !== part);
                    void change(target.checked ? [...others, part] : others);
                  }}
                />
                {texts.brief.parts[part]}
              </label>
            ))}
          </div>
        );
    }
    if (schema.enum) return choice(schema.enum, undefined, (option) => option);
    if (schema.type === "boolean") {
      const on = Boolean(value ?? schema.default);
      return (
        <button
          type="button"
          className="switch"
          role="switch"
          aria-label={title}
          aria-checked={on}
          onClick={() => void change(!on)}
        />
      );
    }
    if (schema.type === "integer") return text(asNumber, { type: "number" });
    if (schema.type === "string") return text(asText);
    // Lists and maps are easier to write as text than to click together.
    return <a href={settingsFileLink(key)}>{texts.settings.editJson}</a>;
  }

  /** For options that need more than a name. `none` is the one that holds without any in the file. */
  function explainedChoice(options: Record<string, { name: string; about: string }>, none?: string) {
    return (
      <div className="modes" role="radiogroup" aria-label={title}>
        {Object.entries(options).map(([option, { name, about }]) => (
          <label key={option}>
            <input
              type="radio"
              checked={option === (value ?? schema.default ?? none)}
              onChange={() => void change(option === none ? undefined : option)}
            />
            <span>
              <b>{name}</b>
              <span>{withCode(about)}</span>
            </span>
          </label>
        ))}
      </div>
    );
  }

  /** `none` is the name of the default if it is none of the options. */
  function choice(options: string[], none: string | undefined, nameOf: (option: string) => string) {
    return (
      <select
        aria-label={title}
        value={String(value ?? schema.default ?? "")}
        onChange={({ target }) =>
          void change(schema.type === "integer" ? Number(target.value) : target.value || undefined)
        }
      >
        {none && <option value="">{none}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {nameOf(option)}
          </option>
        ))}
      </select>
    );
  }

  return (
    <section ref={section} className={changed ? "setting changed" : "setting"} aria-labelledby={id}>
      <div className="title">
        <h3 id={id}>{title}</h3>
        <code>{key}</code>
        {saved && <small role="status">{texts.settings.saved}</small>}
        {changed && (
          <button type="button" className="link" onClick={() => void change(undefined)}>
            {texts.settings.reset}
          </button>
        )}
      </div>
      <p className="dim">
        {withCode(help)}
      </p>
      {renderControl()}
      {note}
      {problem && (
        <p className="alert" role="alert">
          {explain(texts, problem)}
        </p>
      )}
    </section>
  );
}

type AzureModel = NonNullable<NonNullable<ConfigFile["azure"]>["models"]>[number];

const asNumber: Format = { write: (value) => String(value ?? ""), read: Number };

/** Without a line, it is reset. */
const asLines: Format = {
  write: (value) => ((value ?? []) as string[]).join("\n"),
  read: (text) => {
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    return lines.length > 0 ? lines : undefined;
  },
};

/** One model per line: "id" or "id = deployment". What else is set for a model stays. */
const asModels = (current: AzureModel[]): Format => ({
  write: (value) =>
    ((value ?? []) as AzureModel[])
      .map(({ id, deployment }) => (deployment ? `${id} = ${deployment}` : id))
      .join("\n"),
  read: (text) =>
    text
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => {
        const [id = "", deployment] = line.split("=").map((part) => part.trim());
        const levels = current.find((model) => model.id === id)?.efforts;
        return { id, ...(deployment && { deployment }), ...(levels && { efforts: levels }) };
      }),
});

/** Shows what stands between backticks as code. */
export function withCode(text: string): ReactNode {
  return text.split("`").map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part));
}
