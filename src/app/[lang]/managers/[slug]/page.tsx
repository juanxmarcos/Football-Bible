import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonPage } from "@/components/PersonPage";
import { getDictionary, isLocale, locales } from "@/lib/i18n";
import { getEntityGrades } from "@/lib/data/grades";
import { getPerson, listProminentSlugs } from "@/lib/data/people";
import { getCountryBanner, getDefaultBanner, getTeamBanner } from "@/lib/data/shared";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/managers/[slug]">;

/** The best-known people are built ahead of time; everyone else on first visit, then cached. */
export async function generateStaticParams() {
  const slugs = await listProminentSlugs("manager");
  return locales.flatMap((lang) => slugs.map((slug) => ({ lang, slug })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};
  const person = await getPerson(lang, slug, "manager");
  if (!person) return {};
  const team = person.currentManagedTeam?.name ?? null;
  return pageMetadata(lang, person.name, getDictionary(lang).person.managerDescription(person.name, team), { en: urls.manager("en", person.slug), es: urls.manager("es", person.slug) });
}

export default async function ManagerPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const person = await getPerson(lang, slug, "manager");
  if (!person) notFound();
  return <PersonPage person={person} role="manager" locale={lang} grades={await getEntityGrades(lang, "manager", person.id)} banner={(person.currentManagedTeam ? await getTeamBanner(person.currentManagedTeam.id) : null) ?? await getCountryBanner({ iso2: person.flag }) ?? await getDefaultBanner(person.slug)} />;
}
