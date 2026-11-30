import type { Locale } from "@/lib/i18n";

/** One place that knows the URL of every page. */
export const urls = {
  home: (l: Locale) => `/${l}`,
  competitions: (l: Locale) => `/${l}/competitions`,
  competition: (l: Locale, slug: string) => `/${l}/competitions/${slug}`,
  season: (l: Locale, slug: string, season: string) => `/${l}/competitions/${slug}/${season}`,
  clubs: (l: Locale) => `/${l}/clubs`,
  club: (l: Locale, slug: string) => `/${l}/clubs/${slug}`,
  player: (l: Locale, slug: string) => `/${l}/players/${slug}`,
  manager: (l: Locale, slug: string) => `/${l}/managers/${slug}`,
};
