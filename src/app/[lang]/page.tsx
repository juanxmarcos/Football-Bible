import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteConfig } from "../../../site.config";
import { AdSlot } from "@/components/AdSlot";
import { CompetitionGroups } from "@/components/CompetitionGroups";
import { isLocale } from "@/lib/i18n";
import { listCompetitions } from "@/lib/data/competitions";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  return pageMetadata(lang, null, siteConfig.description[lang], { en: urls.home("en"), es: urls.home("es") });
}

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const competitions = await listCompetitions(lang);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          <Link href={urls.home(lang)}>{siteConfig.name}</Link>
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{siteConfig.description[lang]}</p>
      </div>
      <AdSlot placement="leaderboard" locale={lang} />
      <CompetitionGroups competitions={competitions} locale={lang} />
    </div>
  );
}
