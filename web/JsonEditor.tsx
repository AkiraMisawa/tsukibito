import "monaco-editor/features/register.all.js";
import * as monaco from "monaco-editor/editor/editor.api.js";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import { jsonDefaults } from "monaco-editor/languages/features/json/register.js";
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker";
import { useEffect, useRef } from "react";
import type { SettingSchema } from "../shared/settings.ts";
import { useAppearance, type Appearance } from "./appearance.ts";
import { useTexts } from "./language.ts";

type Props = {
  /** Used at first, and again when the version changes. The editor keeps what is typed itself. */
  text: string;
  version: number;
  schema: SettingSchema;
  /** The setting to go to */
  path?: string[];
  onChange: (text: string) => void;
  onSave: () => void;
  /** The first mistake in the text, with its line, or null */
  onMistake: (mistake: string | null) => void;
};

// The editor would load this by itself, but whoever is quicker would get no explanations.
// @ts-expect-error: Monaco has no types for it.
await import("monaco-editor/languages/features/json/jsonMode.js");

const FILE = monaco.Uri.parse("file:///config.json");
/** Where "$schema" in the file leads */
const SCHEMA = "file:///config.schema.json";
const DARK = matchMedia("(prefers-color-scheme: dark)");

self.MonacoEnvironment = {
  getWorker: (_, label) => (label === "json" ? new JsonWorker() : new EditorWorker()),
};

/** The editor of VS Code, with completion and checks from the schema */
export default function JsonEditor(props: Props) {
  const { text, version, schema, path } = props;
  const texts = useTexts();
  const appearance = useAppearance();
  const place = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(null);
  /** The editor is made once and calls what is current. */
  const current = useRef({ ...props, texts, appearance });
  current.current = { ...props, texts, appearance };

  useEffect(() => {
    const model = monaco.editor.createModel(current.current.text, "json", FILE);
    const created = monaco.editor.create(place.current!, {
      model,
      theme: DARK.matches ? "vs-dark" : "vs",
      automaticLayout: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      ...toFontOptions(current.current.appearance),
      tabSize: 2,
      padding: { top: 8, bottom: 8 },
      quickSuggestions: { strings: true, other: true, comments: false },
      // The lists would be cut off at the edge of the editor.
      fixedOverflowWidgets: true,
    });
    editor.current = created;
    const recolor = () => monaco.editor.setTheme(DARK.matches ? "vs-dark" : "vs");
    DARK.addEventListener("change", recolor);
    const listeners = [
      model.onDidChangeContent(() => current.current.onChange(model.getValue())),
      monaco.editor.onDidChangeMarkers(() => {
        const [first] = monaco.editor
          .getModelMarkers({ resource: FILE })
          .sort((a, b) => a.startLineNumber - b.startLineNumber);
        const { onMistake, texts } = current.current;
        onMistake(first ? texts.settings.line(first.startLineNumber, first.message) : null);
      }),
    ];
    created.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => current.current.onSave());
    return () => {
      DARK.removeEventListener("change", recolor);
      for (const listener of listeners) listener.dispose();
      created.dispose();
      model.dispose();
    };
  }, []);

  // The file can say something else about the font once it is saved.
  useEffect(() => editor.current!.updateOptions(toFontOptions(appearance)), [appearance]);

  useEffect(() => {
    jsonDefaults.setDiagnosticsOptions({
      validate: true,
      allowComments: true,
      trailingCommas: "ignore",
      // The app refuses what the schema doesn't allow.
      schemaValidation: "error",
      schemas: [{ uri: SCHEMA, fileMatch: [FILE.toString()], schema }],
    });
    // The page may read the same schema again. Setting it anew would end a completion in progress.
  }, [JSON.stringify(schema)]);

  useEffect(() => {
    const model = editor.current!.getModel()!;
    // Setting the same text again would move the cursor to the start.
    if (model.getValue() !== text) model.setValue(text);
  }, [version]);

  useEffect(() => {
    if (!path) return;
    // The names of a path stand one after another in the text.
    const model = editor.current!.getModel()!;
    let position = new monaco.Position(1, 1);
    for (const name of path) {
      const match = model.findNextMatch(JSON.stringify(name), position, false, true, null, false);
      if (!match || match.range.getStartPosition().isBefore(position)) break;
      position = match.range.getEndPosition();
    }
    editor.current!.setPosition(position);
    editor.current!.revealPositionInCenter(position);
    editor.current!.focus();
  }, [path?.join()]);

  return <div className="editor" ref={place} />;
}

const toFontOptions = ({ codeFont, fontSize }: Appearance) => ({
  fontFamily: codeFont,
  fontSize,
  lineHeight: Math.round(1.5 * fontSize),
});
