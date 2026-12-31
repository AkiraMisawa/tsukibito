import { createCSSVariablesTheme, i18n, registerCustomTheme } from "@pierre/diffs";
import type { FileDiffProps } from "@pierre/diffs/react";
import { useLayoutEffect } from "react";
import "./codeLanguages.ts";
import { useLanguage, useTexts } from "./language.ts";

const THEME = "tsukibito";
registerCustomTheme(
  THEME,
  () => Promise.resolve(createCSSVariablesTheme({ name: THEME, variablePrefix: "--code-" })),
  "diffs",
);

/** How the library draws differences. The rest is in style.css */
export const LOOK = {
  theme: { light: THEME, dark: THEME },
  themeType: "system",
  diffStyle: "unified",
  disableFileHeader: true,
  overflow: "wrap",
  hunkSeparators: "line-info",
  diffIndicators: "classic",
  lineDiffType: "word-alt",
} satisfies FileDiffProps<undefined, undefined>["options"];

/** Gives the library its texts in the language of the user. */
export function useLibraryTexts() {
  const language = useLanguage();
  const { changes: texts } = useTexts();
  useLayoutEffect(() => {
    const { unchanged, showAll, showLine, noNewline } = texts;
    const messages = { unmodifiedLines: unchanged, expandAll: showAll, expandLine: showLine, noNewlineAtEndOfFile: noNewline };
    i18n.set({ locale: language, messages });
  }, [language]);
}
