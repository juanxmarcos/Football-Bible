import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonPage } from "@/components/PersonPage";
import { getDictionary, isLocale } from "@/lib/i18n";
import { getPerson } from "@/lib/data/people";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

type Props = PageProps<"/[lang]/players/[slug]">;

/** Built on first visit and then cached: there are too many people to build them all up front. */
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!isLocale(lang)) return {};
  const person = await getPerson(lang, slug, "player");
  if (!person) return {};
  const team = person.currentTeam?.name ?? null;
  return pageMetadata(lang, person.name, getDictionary(lang).person.playerDescription(person.name, team), { en: urls.player("en", person.slug), es: urls.player("es", person.slug) });
}

export default async function PlayerPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!isLocale(lang)) notFound();
  const person = await getPerson(lang, slug, "player");
  if (!person) notFound();
  return <PersonPage person={person} role="player" locale={lang} />;
}
