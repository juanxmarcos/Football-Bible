import type { Metadata } from "next";
import { locales, type Locale } from "@/lib/i18n";

/** Title, description, canonical URL and language alternates for one page. `paths` maps each locale to its URL. */
export function pageMetadata(locale: Locale, title: string | null, description: string, paths: Record<Locale, string>, /** False on pages that have a share card of their own beside them. */ siteCard = true): Metadata {
  return {
    ...(title ? { title } : {}),
    description,
    alternates: {
      canonical: paths[locale],
      languages: { ...Object.fromEntries(locales.map((l) => [l, paths[l]])), "x-default": paths.en },
    },
    // The site's own card is the share image wherever a page has no card of its own.
    openGraph: { title: title ?? undefined, description, url: paths[locale], locale: locale === "es" ? "es_ES" : "en_GB", type: "website", ...(siteCard ? { images: [{ url: `/${locale}/opengraph-image`, width: 1200, height: 630, alt: "Football Bible" }] } : {}) },
    twitter: { card: "summary_large_image", title: title ?? undefined, description },
  };
}
