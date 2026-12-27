import { useEffect, useId, useState, type ReactNode } from "react";
import type { ModelOption } from "../shared/chat.ts";
import type { ConfigFile } from "../shared/config.ts";
import { efforts, type Effort } from "../shared/effort.ts";
import { locales, type Language } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import type { Setting, SettingsView } from "../shared/settings.ts";
import { toProblem } from "./api.ts";
import { offeredEfforts } from "./EffortPicker.tsx";
import { useTexts } from "./language.ts";
import { ModelPicker } from "./ModelPicker.tsx";
import { settingsFileLink } from "./place.ts";
import { Weekdays } from "./Weekdays.tsx";

type Props = {
  setting: Setting;
  /** What the file says, or undefined if the default is in use */
  value: unknown;
  view: SettingsView;
  models: ModelOption[];
  /** Shown below, such as whether it works */
  note?: ReactNode;
  /** Without a value, the setting gets its default again. */
  onChange: (value: unknown) => Promise<void>;
};

/** A setting with its explanation. It is marked if it was changed, and can be reset then. */
export function SettingItem({ setting, value, view, models, note, onChange }: Props) {
  const texts = useTexts();
  const { key, schema } = setting;
  const { title, help } = texts.settings.items[key];
  const id = useId();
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
        return choice(schema.enum!, texts.settings.languageAuto, (language) =>
          locales[language as Language].languageName,
        );
      case "defaultModel":
        return (
          <ModelPicker
            label={title}
            options={models}
            value={(value as string) ?? ""}
            noneLabel={texts.settings.defaultModelAuto}
            onChange={(id) => void change(id || undefined)}
          />
        );
      case "defaultEffort": {
        const offered = offeredEfforts(models, null);
        const levels = efforts.filter((effort) => effort === value || offered.includes(effort));
        return choice(levels, texts.effort.standard, (level) => texts.effort.levels[level as Effort]);
      }
      case "instructions":
        return text(asText, { multiline: true });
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
      case "personalRepository":
        return text(asText, { placeholder: "https://github.com/my-name/tsukibito-settings" });
      case "workday.start":
      case "workday.end":
      case "workday.breakStart":
      case "workday.breakEnd":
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

  /** `none` is the name of the default if it is none of the options. */
  function choice(options: string[], none: string | undefined, nameOf: (option: string) => string) {
    return (
      <select
        aria-label={title}
        value={String(value ?? schema.default ?? "")}
        onChange={(event) => void change(event.target.value || undefined)}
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
    <section className={changed ? "setting changed" : "setting"} aria-labelledby={id}>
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
        {help.split("`").map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part))}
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

/** How a value is written in a text field. An empty field stands for the default. */
export type Format = { write: (value: unknown) => string; read: (text: string) => unknown };

export const asText: Format = { write: (value) => String(value ?? ""), read: (text) => text.trim() };
const asNumber: Format = { write: (value) => String(value ?? ""), read: Number };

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

type TextProps = {
  label: string;
  value: unknown;
  format: Format;
  multiline?: boolean;
  type?: "text" | "number" | "time";
  /** Whether a form refuses to go on without it */
  required?: boolean;
  placeholder?: string;
  onChange: (value: unknown) => Promise<void>;
};

/** Saves when the user leaves the field, or with Enter if it has one line. */
export function TextControl(props: TextProps) {
  const { label, value, format, multiline, type = "text", required, placeholder, onChange } = props;
  const written = format.write(value);
  const [text, setText] = useState(written);

  // It can change elsewhere, for example in the file.
  useEffect(() => setText(written), [written]);

  function save() {
    if (text.trim() !== written) void onChange(text.trim() ? format.read(text) : undefined);
  }

  const field = {
    "aria-label": label,
    value: text,
    required,
    placeholder,
    onBlur: save,
  };
  if (multiline) {
    return <textarea rows={2} {...field} onChange={(event) => setText(event.target.value)} />;
  }
  return (
    <input
      type={type}
      {...field}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={({ key, nativeEvent }) => key === "Enter" && !nativeEvent.isComposing && save()}
    />
  );
}
