import { getShareCard } from "@/lib/data/share";
import { isLocale } from "@/lib/i18n";
import { OG_SIZE, profileCard } from "@/lib/og";

export const alt = "Football Bible";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ lang: string; slug: string }> }) {
  const { lang, slug } = await params;
  const card = isLocale(lang) ? await getShareCard(lang, "national_team", decodeURIComponent(slug)).catch(() => null) : null;
  return profileCard({ name: card?.name ?? "Football Bible", line: card?.line ?? null, grade: card?.grade ?? null, kind: lang === "es" ? "Selección" : "National team", lang });
}
