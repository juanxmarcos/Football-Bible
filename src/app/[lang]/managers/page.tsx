import { notFound, permanentRedirect } from "next/navigation";
import { isLocale, locales } from "@/lib/i18n";
import { urls } from "@/lib/urls";

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

/** There is no separate index of managers: they are browsed through their ranking, so the bare address leads there. */
export default async function Page({ params }: PageProps<"/[lang]/managers">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  permanentRedirect(urls.rankings(lang, "managers"));
}
