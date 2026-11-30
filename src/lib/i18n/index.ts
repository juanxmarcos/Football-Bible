import { siteConfig, type Locale } from "../../../site.config";
import en from "./en";
import es from "./es";

export type { Locale };
export type Dictionary = typeof en;

const dictionaries: Record<Locale, Dictionary> = { en, es };

export const locales = siteConfig.locales;

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
