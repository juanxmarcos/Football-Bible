import Link from "next/link";
import { getDictionary, type Locale } from "@/lib/i18n";
import type { CompetitionListItem } from "@/lib/data/competitions";
import { urls } from "@/lib/urls";

/** Competitions grouped as leagues, club cups and national team tournaments. */
export function CompetitionGroups({ competitions, locale }: { competitions: CompetitionListItem[]; locale: Locale }) {
  const t = getDictionary(locale);
  const groups = [
    { title: t.home.leagues, seasonLabel: t.home.currentSeason, items: competitions.filter((c) => c.kind === "league") },
    { title: t.home.clubCups, seasonLabel: t.home.currentSeason, items: competitions.filter((c) => c.kind === "cup") },
    { title: t.home.international, seasonLabel: t.home.latestEdition, items: competitions.filter((c) => c.kind === "international") },
  ];
  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <section key={group.title}>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{group.title}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {group.items.map((c) => (
              <li key={c.id}>
                <Link href={urls.competition(locale, c.slug)} className="block rounded border border-border bg-surface px-3 py-2 hover:border-accent">
                  <div className="font-medium">{c.name}</div>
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
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
