import { en, type Texts } from "./en.ts";
import { ja } from "./ja.ts";

export type { Texts };

/** To add a language, write its file and list it here. */
export const locales = { en, ja } satisfies Record<string, Texts>;

export type Language = keyof typeof locales;

export const languages = Object.keys(locales) as Language[];

/** The first supported language among the browser's preferences, or English. */
export function pickLanguage(preferences: readonly string[]): Language {
  const codes = preferences.map((preference) => preference.split("-")[0]);
  return languages.find((language) => language === codes.find((code) => code! in locales)) ?? "en";
}
