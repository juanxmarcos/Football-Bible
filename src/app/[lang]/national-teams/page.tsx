import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/PageHero";
import { getDefaultBanner } from "@/lib/data/shared";
import { Flag } from "@/components/Flag";
import { getDictionary, isLocale } from "@/lib/i18n";
import { listNationalTeams } from "@/lib/data/national";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]/national-teams">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, t.national.all, t.national.allDescription, { en: urls.nationalTeams("en"), es: urls.nationalTeams("es") });
}

export default async function NationalTeamsPage({ params }: PageProps<"/[lang]/national-teams">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  const groups = await listNationalTeams(lang);
  return (
    <div>
      <PageHero locale={lang} banner={await getDefaultBanner("national-teams")} crumbs={[{ name: t.common.home, href: urls.home(lang) }, { name: t.national.all, href: urls.nationalTeams(lang) }]} title={t.national.all} subtitle={t.national.allDescription} />
      <div className="space-y-8">
        {groups.map((group) => (
          <section key={group.confederation ?? "other"}>
            <h2 className="display mb-3 text-2xl">{group.confederation ?? t.national.other} <span className="font-mono text-sm font-normal tracking-normal text-muted">{group.teams.length}</span></h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {group.teams.map((team) => (
                <li key={team.id}>
                  <Link href={urls.nationalTeam(lang, team.slug)} className="card flex items-center justify-between gap-2 px-3 py-2 text-sm hover:shadow-md">
                    <span className="flex min-w-0 items-center gap-2"><Flag code={team.flag} /><span className="truncate font-medium">{team.name}</span></span>
                    {team.code && <span className="shrink-0 font-mono text-xs text-muted">{team.code}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
