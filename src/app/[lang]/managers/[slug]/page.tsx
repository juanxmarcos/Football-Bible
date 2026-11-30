import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonPage } from "@/components/PersonPage";
import { getDictionary, isLocale } from "@/lib/i18n";
import { getPerson } from "@/lib/data/people";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/managers/[slug]">;

/** Built on first visit and then cached: there are too many people to build them all up front. */
export async function generateStaticParams() {
  return [];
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
  return <PersonPage person={person} role="manager" locale={lang} />;
}
