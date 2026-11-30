import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Initials } from "@/components/TeamLink";
import { getDictionary, isLocale } from "@/lib/i18n";
import { listCurrentClubs } from "@/lib/data/clubs";
import { pageMetadata } from "@/lib/seo";
import { urls } from "@/lib/urls";

export async function generateMetadata({ params }: PageProps<"/[lang]/clubs">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};
  const t = getDictionary(lang);
  return pageMetadata(lang, t.club.allClubs, t.club.clubsDescription, { en: urls.clubs("en"), es: urls.clubs("es") });
}

export default async function ClubsPage({ params }: PageProps<"/[lang]/clubs">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  const groups = await listCurrentClubs(lang);
  return (
    <div>
      <Breadcrumbs items={[{ name: t.common.home, href: urls.home(lang) }, { name: t.nav.clubs, href: urls.clubs(lang) }]} />
      <h1 className="text-2xl font-semibold tracking-tight">{t.club.allClubs}</h1>
      <p className="mb-5 mt-1 text-sm text-muted">{t.club.clubsDescription}</p>
      <div className="space-y-8">
        {groups.map((group) => (
          <section key={group.competition.slug}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
              <Link href={urls.competition(lang, group.competition.slug)} className="hover:text-foreground">{group.competition.name}</Link>{" "}
              <span className="font-mono font-normal">{group.competition.seasonLabel}</span>
            </h2>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {group.clubs.map((club) => (
                <li key={club.id}>
                  <Link href={urls.club(lang, club.slug)} className="flex items-center gap-2 rounded border border-border bg-surface px-2 py-1.5 hover:border-accent">
                    <Initials name={club.name} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{club.name}</span>
                      {club.city && <span className="block truncate text-xs text-muted">{club.city}</span>}
                    </span>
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
