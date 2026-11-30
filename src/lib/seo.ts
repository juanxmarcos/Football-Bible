import type { Metadata } from "next";
import { locales, type Locale } from "@/lib/i18n";

/** Title, description, canonical URL and language alternates for one page. `paths` maps each locale to its URL. */
export function pageMetadata(locale: Locale, title: string | null, description: string, paths: Record<Locale, string>): Metadata {
  return {
    ...(title ? { title } : {}),
    description,
    alternates: {
      canonical: paths[locale],
      languages: { ...Object.fromEntries(locales.map((l) => [l, paths[l]])), "x-default": paths.en },
    },
    openGraph: { title: title ?? undefined, description, url: paths[locale], locale: locale === "es" ? "es_ES" : "en_GB", type: "website" },
  };
}
