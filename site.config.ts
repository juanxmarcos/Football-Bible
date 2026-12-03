/**
 * Single place for the site's identity. Change the name here and it changes everywhere
 * (page titles, header, manifest, structured data).
 */
export const siteConfig = {
  name: "Football Bible",
  shortName: "Football Bible",
  tagline: {
    en: "Football reference and ratings",
    es: "Referencia y valoraciones de fútbol",
  },
  description: {
    en: "A searchable football database of clubs, national teams, players, managers and competitions, each graded from 0 to 10.",
    es: "Una base de datos de fútbol con clubes, selecciones, jugadores, entrenadores y competiciones, cada uno valorado de 0 a 10.",
  },
  /** Public URL of the site, without a trailing slash. Set NEXT_PUBLIC_SITE_URL in production. */
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  /**
   * Image switches. Crests and competition logos are trademarks of their owners and are shown without a
   * licence from them; set either to false to fall back to initials everywhere. Photos come from
   * Wikimedia Commons under free licences and are credited on each person's page.
   */
  images: { crests: true, competitionLogos: true, photos: true },
  /**
   * Advertising. While no ad network is connected the slots are not drawn at all, so readers never see an
   * empty box. Set to true once ads are actually being served; each placement then reserves its final size.
   */
  ads: { enabled: false },
  locales: ["en", "es"] as const,
  defaultLocale: "en" as const,
} as const;

export type Locale = (typeof siteConfig.locales)[number];
