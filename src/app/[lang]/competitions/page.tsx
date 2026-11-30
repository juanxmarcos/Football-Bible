import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../../site.config";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { CompetitionGroups } from "@/components/CompetitionGroups";
import { getDictionary, isLocale } from "@/lib/i18n";
import { listCompetitions } from "@/lib/data/competitions";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]/competitions">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, t.nav.competitions, siteConfig.description[lang], { en: urls.competitions("en"), es: urls.competitions("es") });
}

export default async function CompetitionsPage({ params }: PageProps<"/[lang]/competitions">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  return (
    <div>
      <Breadcrumbs items={[{ name: t.common.home, href: urls.home(lang) }, { name: t.nav.competitions, href: urls.competitions(lang) }]} />
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{t.nav.competitions}</h1>
      <CompetitionGroups competitions={await listCompetitions(lang)} locale={lang} />
    </div>
  );
}
