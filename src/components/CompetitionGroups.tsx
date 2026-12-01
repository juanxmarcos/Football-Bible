import Link from "next/link";
import { getDictionary, type Locale } from "@/lib/i18n";
import type { CompetitionListItem } from "@/lib/data/competitions";
import { urls } from "@/lib/urls";
import { siteConfig } from "../../site.config";

/** Competition logo on a white tile (logos are drawn for light backgrounds), or nothing when unavailable or switched off. */
export function CompetitionLogo({ url, size = 40 }: { url: string | null; size?: number }) {
  if (!url || !siteConfig.images.competitionLogos) return null;
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white p-1" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" width={size - 8} height={size - 8} loading="lazy" decoding="async" className="h-full w-full object-contain" />
    </span>
  );
}


/** Competitions grouped as leagues, club cups and national team tournaments. */
export function CompetitionGroups({ competitions, locale }: { competitions: CompetitionListItem[]; locale: Locale }) {
  const t = getDictionary(locale);
  const of = (scope: CompetitionListItem["scope"]) => competitions.filter((c) => c.scope === scope);
  const groups = [
    { title: t.home.leagues, seasonLabel: t.home.currentSeason, items: of("league") },
    { title: t.home.clubCups, seasonLabel: t.home.currentSeason, items: of("club_international") },
    { title: t.home.domesticCups, seasonLabel: t.home.currentSeason, items: of("domestic_cup") },
    { title: t.home.international, seasonLabel: t.home.latestEdition, items: of("national") },
  ].filter((g) => g.items.length > 0);
  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <section key={group.title}>
          <h2 className="display mb-3 text-2xl">{group.title}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {group.items.map((c) => (
              <li key={c.id}>
                <Link href={urls.competition(locale, c.slug)} className="card flex items-center gap-3 px-4 py-3 transition-shadow hover:shadow-md">
                  <CompetitionLogo url={c.logoUrl} />
                  <div className="min-w-0">
                  <div className="font-semibold">{c.name}</div>
                  <dl className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted">
                    {c.currentSeasonLabel && (
                      <div className="flex gap-1">
                        <dt>{group.seasonLabel}:</dt>
                        <dd className="font-mono text-foreground">{c.currentSeasonLabel}</dd>
                      </div>
                    )}
                    {c.foundedYear && (
                      <div className="flex gap-1">
                        <dt>{t.common.founded}:</dt>
                        <dd className="font-mono text-foreground">{c.foundedYear}</dd>
                      </div>
                    )}
                  </dl>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
