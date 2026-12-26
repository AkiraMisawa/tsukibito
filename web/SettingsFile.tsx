import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Language } from "../shared/locales/index.ts";
import { explain, type Problem } from "../shared/problems.ts";
import { explainSchema, listSettings, type SettingsView } from "../shared/settings.ts";
import { fetchSettingsFile, saveSettingsFile, toProblem } from "./api.ts";
import { useTexts } from "./language.ts";
import { leaveWithoutAsking, useReturn } from "./leaving.ts";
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

/** What isn't saved yet, kept while the user looks at another page */
let draft: File | null = null;

/** The settings file as text, in the editor of VS Code */
export function SettingsFile({ view, setting, onChange }: Props) {
  const texts = useTexts();
  const { schema, configPath } = view;
  const [file, setFile] = useState(draft);
  const [mistake, setMistake] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [saved, setSaved] = useState(false);
  const edited = file !== null && file.text !== file.base;
  draft = edited ? file : null;

  const explained = useMemo(() => explainSchema(schema, texts), [schema, texts]);
  const path = listSettings(schema).find(({ key }) => key === setting)?.path;

  const report = (error: unknown) => setProblem(toProblem(error));
  const load = (text: string) =>
    setFile((now) => ({ text, base: text, version: (now?.version ?? 0) + 1 }));

  // Another editor or the page can change the file. What isn't saved here stays.
  const unsaved = useRef(edited);
  unsaved.current = edited;
  const refresh = useCallback(() => {
    fetchSettingsFile().then((text) => unsaved.current || load(text), report);
  }, []);
  useEffect(refresh, [view]);
  useReturn(refresh);

  async function save() {
    if (!file || !edited) return;
    setProblem(null);
    try {
      const changed = await saveSettingsFile(file.text, file.base);
      setFile((now) => now && { ...now, base: file.text });
      setSaved(true);
      onChange(changed);
    } catch (error) {
      report(error);
    }
  }

  function edit(text: string) {
    setSaved(false);
    setProblem(null);
    setFile((now) => now && { ...now, text });
  }

  function loadAgain() {
    setProblem(null);
    fetchSettingsFile().then(load, report);
  }

  return (
    <main className="settings-file">
      <header>
        <span className="path">{configPath}</span>
        <a className="button" href={editorLink(configPath)} onClick={leaveWithoutAsking}>
          {texts.settings.openEditor}
        </a>
        <button type="button" className="main" disabled={!edited} onClick={() => void save()}>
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
            onSave={() => void save()}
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
    </main>
  );
}

/** See "Opening VS Code with URLs" in its documentation. Paths of Windows start with a letter. */
function editorLink(path: string): string {
  const parts = path.replaceAll("\\", "/").split("/").map(encodeURIComponent);
  const encoded = parts.join("/").replace("%3A", ":");
  return `vscode://file${encoded.startsWith("/") ? "" : "/"}${encoded}`;
}
