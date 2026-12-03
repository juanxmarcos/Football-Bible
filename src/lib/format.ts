import type { Locale } from "@/lib/i18n";

/** "2026-09-20" -> "20 Sep 2026" / "20 sept 2026". Dates are calendar dates, so they are formatted in UTC. */
export function formatDate(date: string, locale: Locale, withYear = true): string {
  return new Intl.DateTimeFormat(locale === "es" ? "es-ES" : "en-GB", {
    day: "numeric", month: "short", year: withYear ? "numeric" : undefined, timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-GB").format(value);
}

/** Image credits as Commons gives them sometimes repeat the author ("Unknown authorUnknown author"): show it once. */
export function cleanCredit(credit: string | null | undefined): string | null {
  return credit ? credit.replace(/^(.{4,}?)\1+/, "$1") : null;
}
