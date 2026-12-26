import { createContext, useContext } from "react";
import { locales, type Language, type Texts } from "../shared/locales/index.ts";

export const LanguageContext = createContext<Language>("en");

/** The language of the UI, for formatting dates and numbers */
export function useLanguage(): Language {
  return useContext(LanguageContext);
}

/** The sentences of the UI in the current language */
export function useTexts(): Texts {
  return locales[useLanguage()];
}
