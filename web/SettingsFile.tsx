import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Language } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { explainSchema, listSettings, type SettingsView } from "../shared/settings.ts";
import { fetchSettingsFile, saveSettingsFile, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";
import { leaveWithoutAsking, useReturn } from "./leaving.ts";
import { PageMain } from "./PageMain.tsx";
import { SettingsNotice } from "./SettingsNotice.tsx";

/** The texts of the editor in other languages. It reads them only once, when it is loaded. */
const editorTexts: Partial<Record<Language, () => Promise<unknown>>> = {
  ja: () => import("monaco-editor/nls/lang/ja.js"),
};

/** It is large, and only this view needs it. */
const JsonEditor = lazy(async () => {
  await editorTexts[document.documentElement.lang as Language]?.();
  return import("./JsonEditor.tsx");
});

type Props = {
  view: SettingsView;
  /** The setting to go to */
  setting?: string;
  onChange: (view: SettingsView) => void;
};

type File = {
  /** What the user has made of it */
  text: string;
  /** What was read */
  base: string;
  /** Grows when the text comes from the file and not from the user */
  version: number;
};

/**
 * The file as it is now. What the page shows can be a moment behind, too old for saving. It stays
 * while the user looks at another page, with what isn't saved yet.
 */
let current: File | null = null;

const isEdited = (file: File | null) => file !== null && file.text !== file.base;

/** The settings file as text, in the editor of VS Code */
export function SettingsFile({ view, setting, onChange }: Props) {
  const texts = useTexts();
  const { schema, configPath } = view;
  const [file, setFile] = useState(current);
  const [mistake, setMistake] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState(false);
  const edited = isEdited(file);

  const explained = useMemo(() => explainSchema(schema, texts), [schema, texts]);
  const path = listSettings(schema).find(({ key }) => key === setting)?.path;

  const report = (error: unknown) => setProblem(toProblem(error));

  function update(next: File) {
    current = next;
    setFile(next);
  }

  /** Changes the editor at once, or it would replace what the user types until it changes. */
  const load = (text: string) =>
    flushSync(() => update({ text, base: text, version: (current?.version ?? 0) + 1 }));

  // Another editor or the page can change the file. What isn't saved here stays.
  const refresh = useCallback(() => {
    const before = current;
    if (isEdited(before)) return;
    fetchSettingsFile().then((text) => current === before && load(text), report);
  }, []);
  useEffect(refresh, [view]);
  useReturn(refresh);

  const saving = useRef<Promise<void>>(Promise.resolve());

  /** One after another, because each save starts from the one before. */
  function save() {
    saving.current = saving.current.then(async () => {
      if (!current || !isEdited(current)) return;
      const { text, base } = current;
      setProblem(null);
      try {
        const changed = await saveSettingsFile(text, base);
        update({ ...current, base: text });
        setSaved(true);
        onChange(changed);
      } catch (error) {
        report(error);
      }
    });
  }

  function edit(text: string) {
    setSaved(false);
    setProblem(null);
    if (current) update({ ...current, text });
  }

  function loadAgain() {
    setProblem(null);
    fetchSettingsFile().then(load, report);
  }

  return (
    <PageMain className="settings-file">
      <header>
        <span className="path">{configPath}</span>
        <a className="button" href={editorLink(configPath)} onClick={leaveWithoutAsking}>
          {texts.settings.openEditor}
        </a>
        <button type="button" className="main" disabled={!edited} onClick={save}>
          {texts.settings.save}
        </button>
      </header>
      <SettingsNotice view={view} />
      <Suspense fallback={<div className="editor" />}>
        {file && (
          <JsonEditor
            text={file.text}
            version={file.version}
            schema={explained}
            path={path}
            onChange={edit}
            onSave={save}
            onMistake={setMistake}
          />
        )}
      </Suspense>
      <p className="under" role="status">
        {mistake && <span className="alert">{mistake}</span>}
        <span className="dim">{edited ? texts.settings.unsaved : saved && texts.settings.saved}</span>
      </p>
      {problem && (
        <p className="notice error" role="alert">
          {explain(texts, problem)}{" "}
          {problem.code === "config-changed" && (
            <button type="button" className="link" onClick={loadAgain}>
              {texts.settings.loadAgain}
            </button>
          )}
        </p>
      )}
    </PageMain>
  );
}

/** See "Opening VS Code with URLs" in its documentation. Paths of Windows start with a letter. */
function editorLink(path: string): string {
  const parts = path.replaceAll("\\", "/").split("/").map(encodeURIComponent);
  const encoded = parts.join("/").replace("%3A", ":");
  return `vscode://file${encoded.startsWith("/") ? "" : "/"}${encoded}`;
}
