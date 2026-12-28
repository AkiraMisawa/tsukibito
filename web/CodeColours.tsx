import { use, useMemo } from "react";
import { createCssVariablesTheme, createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const THEME = "tsukibito";

/** The languages by the names that models write above their code. Each one is loaded when it comes up. */
const LANGUAGES = {
  "bash sh shell zsh console shellscript": () => import("@shikijs/langs/shellscript"),
  "powershell ps1 pwsh": () => import("@shikijs/langs/powershell"),
  "bat batch cmd": () => import("@shikijs/langs/bat"),
  "python py": () => import("@shikijs/langs/python"),
  sql: () => import("@shikijs/langs/sql"),
  "cpp c++ cc h hpp": () => import("@shikijs/langs/cpp"),
  c: () => import("@shikijs/langs/c"),
  "csharp cs c#": () => import("@shikijs/langs/csharp"),
  java: () => import("@shikijs/langs/java"),
  "javascript js jsx": () => import("@shikijs/langs/jsx"),
  "typescript ts": () => import("@shikijs/langs/typescript"),
  tsx: () => import("@shikijs/langs/tsx"),
  "json jsonc json5": () => import("@shikijs/langs/jsonc"),
  "yaml yml": () => import("@shikijs/langs/yaml"),
  toml: () => import("@shikijs/langs/toml"),
  "ini properties": () => import("@shikijs/langs/ini"),
  "xml svg": () => import("@shikijs/langs/xml"),
  html: () => import("@shikijs/langs/html"),
  css: () => import("@shikijs/langs/css"),
  "diff patch": () => import("@shikijs/langs/diff"),
  "docker dockerfile": () => import("@shikijs/langs/docker"),
  "make makefile": () => import("@shikijs/langs/make"),
  "vb vba vbnet": () => import("@shikijs/langs/vb"),
  r: () => import("@shikijs/langs/r"),
  matlab: () => import("@shikijs/langs/matlab"),
};

/**
 * By default, Shiki leaves the rest of a line without colours after half a second. The first line of a
 * language can take longer on a slow computer, because the patterns are built then.
 */
const LIMITS = { tokenizeTimeLimit: 0, tokenizeMaxLineLength: 5000 };

const highlighter = createHighlighterCore({
  themes: [createCssVariablesTheme({ name: THEME, variablePrefix: "--code-" })],
  engine: createJavaScriptRegexEngine(),
});

type Colour = (code: string) => { content: string; color?: string }[][];

/** What colours a language, or null if it is unknown or can't be loaded */
const loading = new Map<string, Promise<Colour | null>>();
function load(language: string): Promise<Colour | null> {
  const loaded = loading.get(language) ?? prepare(language).catch(() => null);
  loading.set(language, loaded);
  return loaded;
}

async function prepare(language: string): Promise<Colour | null> {
  const found = Object.entries(LANGUAGES).find(([names]) => names.split(" ").includes(language));
  if (!found) return null;
  const { default: grammars } = await found[1]();
  const { loadLanguage, codeToTokens } = await highlighter;
  await loadLanguage(grammars);
  // The last one is the language itself. It needs those before it.
  const { name } = grammars.at(-1)!;
  return (code) => codeToTokens(code, { lang: name, theme: THEME, ...LIMITS }).tokens;
}

/** Code with the colours that the style sheet has for its parts */
export default function CodeColours({ code, language }: { code: string; language: string }) {
  const colour = use(load(language));
  const lines = useMemo(() => colour?.(code), [colour, code]);
  if (!lines) return code;
  return lines.map((parts, line) => (
    <span key={line}>
      {line > 0 && "\n"}
      {parts.map(({ content, color }, index) => (
        <span key={index} style={{ color }}>
          {content}
        </span>
      ))}
    </span>
  ));
}
