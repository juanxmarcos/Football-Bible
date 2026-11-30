import { notFound } from "next/navigation";
import { siteConfig } from "../../../site.config";
import { getDictionary, isLocale } from "@/lib/i18n";
import { listCompetitions, type CompetitionListItem } from "@/lib/data/competitions";

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getDictionary(lang);
  const competitions = await listCompetitions(lang);

  const groups: { title: string; seasonLabel: string; items: CompetitionListItem[] }[] = [
    { title: t.home.leagues, seasonLabel: t.home.currentSeason, items: competitions.filter((c) => c.kind === "league") },
    { title: t.home.clubCups, seasonLabel: t.home.currentSeason, items: competitions.filter((c) => c.kind === "cup") },
    { title: t.home.international, seasonLabel: t.home.latestEdition, items: competitions.filter((c) => c.kind === "international") },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{siteConfig.name}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{siteConfig.description[lang]}</p>
      </div>

      {groups.map((group) => (
        <section key={group.title}>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{group.title}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {group.items.map((c) => (
              <li key={c.id} className="rounded border border-border bg-surface px-3 py-2">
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
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
